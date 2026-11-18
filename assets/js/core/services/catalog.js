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
  function filterBooks(filters) {
    const database = db();
    const f = filters || {};
    let list = database.books.map(function (book) {
      return {
        book: book,
        available: availableCopies(database, book.id),
        state: bookState(database, book)
      };
    });

    if (f.query) {
      list = list.filter(function (item) {
        const book = item.book;
        const digits = String(f.query).replace(/[^0-9Xx]/g, '');
        if (digits.length >= 4 && book.isbn && book.isbn.replace(/[^0-9Xx]/g, '').indexOf(digits) >= 0) return true;
        return H.matches(f.query, [book.title, book.author, book.topic, book.category, book.genre, book.publisher, book.isbn]);
      });
    }
    if (f.category) list = list.filter(function (item) { return item.book.category === f.category; });
    if (f.topic) list = list.filter(function (item) { return item.book.topic === f.topic; });
    if (f.genre) list = list.filter(function (item) { return item.book.genre === f.genre; });
    if (f.availability === 'disponibles') list = list.filter(function (item) { return item.available > 0; });
    if (f.availability === 'agotados') list = list.filter(function (item) { return item.available === 0; });
    if (!f.includeArchived) list = list.filter(function (item) { return item.book.active !== false; });

    if (f.sort === 'titulo') {
      list.sort(function (a, b) { return a.book.title.localeCompare(b.book.title, 'es', { sensitivity: 'base' }); });
    } else if (f.sort === 'autor') {
      list.sort(function (a, b) { return a.book.author.localeCompare(b.book.author, 'es', { sensitivity: 'base' }); });
    } else if (f.sort === 'disponibles') {
      list.sort(function (a, b) { return b.available - a.available; });
    } else if (f.sort === 'recientes') {
      list.sort(function (a, b) { return new Date(b.book.createdAt || 0) - new Date(a.book.createdAt || 0); });
    }
    return list;
  }

  function catalogFacets() {
    const database = db();
    const books = database.books.filter(function (b) { return b.active !== false; });
    const countBy = function (key) {
      const map = {};
      books.forEach(function (book) {
        const value = book[key];
        if (value) map[value] = (map[value] || 0) + 1;
      });
      return Object.keys(map).sort(function (a, b) { return a.localeCompare(b, 'es'); })
        .map(function (value) { return { value: value, count: map[value] }; });
    };
    return {
      categories: countBy('category'),
      topics: countBy('topic'),
      genres: countBy('genre')
    };
  }

  function recommendations(userId, limit) {
    const database = db();
    const user = findUser(database, userId);
    const max = limit || 6;
    const candidates = database.books.filter(function (book) {
      return book.active !== false && availableCopies(database, book.id) > 0;
    });
    if (!user || !user.id) {
      return candidates.slice(0, max).map(function (book) {
        return { book: book, score: 0, reason: 'Disponible en la biblioteca' };
      });
    }

    const history = database.loans.filter(function (l) {
      return l.userId === user.id && ['rechazado', 'cancelado'].indexOf(l.status) < 0;
    });
    const weights = { topic: {}, category: {}, genre: {}, author: {} };
    const seen = new Set();

    history.forEach(function (loan) {
      const book = findBook(database, loan.bookId);
      if (!book) return;
      seen.add(book.id);
      const recencyDays = Math.abs(H.daysBetween(loan.pickupDate || H.todayISO(), H.todayISO()));
      const weight = (loan.status === 'devuelto' ? 1 : 1.8) * (recencyDays <= 120 ? 1 : 0.6);
      if (book.topic) weights.topic[book.topic] = (weights.topic[book.topic] || 0) + 3 * weight;
      if (book.category) weights.category[book.category] = (weights.category[book.category] || 0) + 1.5 * weight;
      if (book.genre) weights.genre[book.genre] = (weights.genre[book.genre] || 0) + 1 * weight;
      if (book.author) weights.author[book.author] = (weights.author[book.author] || 0) + 2 * weight;
    });

    const loanCountByBook = {};
    database.loans.forEach(function (l) {
      loanCountByBook[l.bookId] = (loanCountByBook[l.bookId] || 0) + 1;
    });

    const scored = candidates
      .filter(function (book) { return !seen.has(book.id); })
      .map(function (book) {
        const topics = weights.topic[book.topic] || 0;
        const categories = weights.category[book.category] || 0;
        const genres = weights.genre[book.genre] || 0;
        const authors = weights.author[book.author] || 0;
        const popularity = Math.min(2, (loanCountByBook[book.id] || 0) * 0.4);
        const score = topics + categories + genres + authors + popularity;

        const labels = [
          { name: book.topic, value: topics, type: 'tema' },
          { name: book.author, value: authors, type: 'autor' },
          { name: book.category, value: categories, type: 'categoría' },
          { name: book.genre, value: genres, type: 'género' }
        ].filter(function (l) { return l.value > 0; })
          .sort(function (a, b) { return b.value - a.value; });

        const reason = !labels.length
          ? 'Disponible en la biblioteca'
          : labels[0].type === 'autor'
            ? 'Has pedido otros libros de ' + labels[0].name
            : 'Por tu interés en ' + labels[0].name;
        return { book: book, score: score, reason: reason };
      });

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.book.title.localeCompare(b.book.title, 'es');
    });
    return scored.slice(0, max);
  }

  Object.assign(S, {
    filterBooks: filterBooks,
    catalogFacets: catalogFacets,
    recommendations: recommendations
  });
})(window);
