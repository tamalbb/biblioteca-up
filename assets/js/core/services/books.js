(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const S = B.services = B.services || {};
  const H = B.helpers;
  const C = S._shared;
  const {
    db,
    findUser,
    findBook,
    findLoan,
    requireUser,
    assertActor,
    requireAdmin,
    actorOf,
    nowISO,
    cleanText,
    notify,
    notifyAdmins,
    addAudit,
    availableCopies,
    committedCopies,
    bookState,
    activeWarnings,
    completedOnTime,
    openLoans,
    hasOutstandingIssue,
    lateReturnsLast90Days,
    limitInfo,
    identificationFor,
    issueWarningInternal,
    suspendInternal,
    reactivateInternal,
    resolutionLabel,
    maybeAutoReactivate,
    OPEN_STATUSES,
    RESERVED_STATUSES,
    OUT_STATUSES,
    CLOSED_STATUSES,
    SYSTEM,
    ID_TYPES,
    MAX_LOGIN_ATTEMPTS,
    LOCK_MINUTES,
    REMINDER_EVERY_DAYS,
    SUSPENSION_CAUSES
  } = C;
  function validateBookPayload(database, payload, existing) {
    const p = payload || {};
    const title = String(p.title == null && existing ? existing.title : p.title || '').trim();
    const author = String(p.author == null && existing ? existing.author : p.author || '').trim();
    const category = String(p.category == null && existing ? existing.category : p.category || '').trim();
    const topic = String(p.topic == null && existing ? existing.topic : p.topic || '').trim();
    const genre = String(p.genre == null && existing ? existing.genre : p.genre || '').trim();
    const description = String(p.description == null && existing ? existing.description : p.description || '').trim();
    const copies = Number(p.copiesTotal == null && existing ? existing.copiesTotal : p.copiesTotal);
    const yearValue = p.year === undefined ? (existing ? existing.year : null) : p.year;
    const pagesValue = p.pages === undefined ? (existing ? existing.pages : null) : p.pages;
    const hasYear = yearValue !== '' && yearValue != null;
    const hasPages = pagesValue !== '' && pagesValue != null;
    const isbn = String(p.isbn == null && existing ? existing.isbn : p.isbn || '').trim();
    const publisher = String(p.publisher == null && existing ? existing.publisher : p.publisher || '').trim();
    const shelf = String(p.shelf == null && existing ? existing.shelf : p.shelf || '').trim();

    H.assert(title.length >= 2, 'Escribe el título del libro.', 'TITLE_REQUIRED');
    H.assert(author.length >= 2, 'Escribe el autor del libro.', 'AUTHOR_REQUIRED');
    H.assert(category.length >= 2, 'Indica la categoría.', 'CATEGORY_REQUIRED');
    H.assert(topic.length >= 2, 'Indica el tema principal.', 'TOPIC_REQUIRED');
    H.assert(genre.length >= 2, 'Indica el género literario.', 'GENRE_REQUIRED');
    H.assert(description.length >= 10, 'Escribe una descripción de al menos 10 caracteres.', 'DESCRIPTION_REQUIRED');
    H.assert(Number.isInteger(copies) && copies >= 0 && copies <= 999, 'El número de ejemplares debe ser un entero entre 0 y 999.', 'COPIES_INVALID');
    H.assert(title.length <= 200 && author.length <= 160, 'El título o el autor son demasiado largos.', 'TEXT_LENGTH');
    H.assert(description.length <= 1200, 'La descripción no puede superar 1200 caracteres.', 'DESCRIPTION_LENGTH');
    if (hasYear) {
      const year = Number(yearValue);
      const maxYear = H.now().getFullYear() + 1;
      H.assert(Number.isInteger(year) && year >= 1400 && year <= maxYear, 'El año de publicación debe estar entre 1400 y ' + maxYear + '.', 'YEAR_INVALID');
    }
    if (hasPages) {
      const pages = Number(pagesValue);
      H.assert(Number.isInteger(pages) && pages >= 1 && pages <= 20000, 'El número de páginas no es válido.', 'PAGES_INVALID');
    }
    if (isbn) {
      const digits = isbn.replace(/[^0-9Xx]/g, '');
      H.assert(digits.length === 10 || digits.length === 13, 'El ISBN debe tener 10 o 13 dígitos.', 'ISBN_INVALID');
    }
    if (isbn) {
      const duplicate = database.books.find(function (b) {
        return b.isbn && b.isbn.replace(/[^0-9Xx]/g, '') === isbn.replace(/[^0-9Xx]/g, '') &&
          (!existing || b.id !== existing.id);
      });
      H.assert(!duplicate, 'Ese ISBN ya está registrado en otro libro.', 'ISBN_DUPLICATED');
    }
    // Conservar la portada actual no requiere validarla otra vez.
    if (p.cover && !(existing && p.cover === existing.cover)) {
      H.assert(typeof p.cover === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(p.cover), 'La portada no tiene un formato válido.', 'COVER_INVALID');
      H.assert(H.dataUrlSizeKB(p.cover) <= 400, 'La portada es demasiado grande.', 'COVER_SIZE');
    }

    return {
      title: title, author: author, category: category, topic: topic, genre: genre,
      description: description, copiesTotal: copies, isbn: isbn, publisher: publisher,
      shelf: shelf, year: hasYear ? Number(yearValue) : null,
      pages: hasPages ? Number(pagesValue) : null,
      cover: p.cover !== undefined ? p.cover : (existing ? existing.cover : null)
    };
  }

  function createBook(actorId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const data = validateBookPayload(database, payload, null);
    const bookId = H.uid('book');
    const coverKey = data.cover && B.images && B.images.available() ? H.uid('img') : '';
    data.coverKey = '';
    data.coverPendingKey = coverKey;
    data.coverInStore = false;
    B.store.transaction(function (draft) {
      draft.books.push(Object.assign({
        id: bookId,
        active: true,
        createdAt: nowISO()
      }, data));
      addAudit(draft, actor, 'libro agregado', 'book', bookId, '«' + data.title + '» con ' + data.copiesTotal + ' ejemplares.');
    });
    if (coverKey) B.images.save('book', bookId, coverKey, data.cover, '', '');
    return bookId;
  }

  function updateBook(actorId, bookId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const existing = findBook(database, bookId);
    H.assert(existing, 'No se encontró el libro.', 'BOOK_NOT_FOUND');
    const data = validateBookPayload(database, payload, existing);
    const committed = committedCopies(database, bookId);
    H.assert(data.copiesTotal >= committed,
      'No puedes dejar ' + data.copiesTotal + ' ejemplares: hay ' + committed + ' comprometidos en préstamos o reservas.',
      'COPIES_BELOW_COMMITTED');

    const current = payload || {};
    const hasCoverInput = Object.prototype.hasOwnProperty.call(current, 'cover');
    const hasStoredCover = !!(existing.coverKey || existing.coverPendingKey);
    const sameCover = !hasCoverInput ||
      (data.cover === existing.cover && !(data.cover == null && hasStoredCover));
    const previousKey = existing.coverKey || '';
    const previousPendingKey = existing.coverPendingKey || '';
    const coverKey = !sameCover && data.cover && B.images && B.images.available() ? H.uid('img') : '';
    if (!sameCover) {
      data.coverKey = '';
      data.coverPendingKey = coverKey;
      data.coverInStore = false;
    }

    B.store.transaction(function (draft) {
      const target = findBook(draft, bookId);
      Object.assign(target, data);
      addAudit(draft, actor, 'libro actualizado', 'book', bookId, '«' + data.title + '». Ejemplares: ' + data.copiesTotal + '.');
    });

    if (!sameCover) {
      if (coverKey) {
        B.images.save('book', bookId, coverKey, data.cover, previousKey, previousPendingKey);
      } else if (B.images && B.images.available()) {
        if (previousKey) B.images.remove(previousKey);
        if (previousPendingKey) B.images.remove(previousPendingKey);
      }
    }
  }

  function setBookActive(actorId, bookId, active) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const book = findBook(database, bookId);
    H.assert(book, 'No se encontró el libro.', 'BOOK_NOT_FOUND');
    if (!active) {
      const open = database.loans.filter(function (l) {
        return l.bookId === bookId &&
          (C.holdsCopy(l) || RESERVED_STATUSES.concat(['pendiente']).indexOf(l.status) >= 0);
      }).length;
      H.assert(open === 0, 'No puedes archivar un libro con préstamos o solicitudes activas.', 'BOOK_COMMITTED');
    }
    B.store.transaction(function (draft) {
      const target = findBook(draft, bookId);
      target.active = !!active;
      addAudit(draft, actor, active ? 'libro restaurado' : 'libro archivado', 'book', bookId, '«' + target.title + '».');
    });
  }

  Object.assign(S, {
    createBook: createBook,
    updateBook: updateBook,
    setBookActive: setBookActive
  });
})(window);
