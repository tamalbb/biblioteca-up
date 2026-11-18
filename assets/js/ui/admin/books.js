(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const React = global.React;
  const html = B.ui.html;
  const { useState, useMemo, useRef } = React;
  const {
    Icon, Avatar, BookCover, PageHead, Modal, Field, Empty, Badge, StatusBadge, BookStateBadge,
    DataTable, Stat, PasswordInput, useApp, useDb, usePersistentState
  } = B.ui;
  const A = B.ui.admin;
  const {
    findUser,
    findBook,
    findLoan,
    todayISO,
    lateDays,
    capitalize,
    optionalNumber,
    exportCSV,
    loanRowsForExport,
    ActionForm,
    ConfirmAction,
    ReasonAction,
    LOAN_EXPORT_HEADERS
  } = A;
  function BookFormModal(props) {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const existing = props.book;
    const fileRef = useRef(null);
    const [form, setForm] = useState(function () {
      return existing ? Object.assign({}, existing) : {
        title: '', author: '', category: '', topic: '', genre: 'Académico',
        description: '', copiesTotal: 1, isbn: '', publisher: '', year: '', pages: '',
        shelf: '', cover: null
      };
    });
    const [busyImage, setBusyImage] = useState(false);
    const [imageError, setImageError] = useState('');

    const categories = Array.from(new Set(db.books.map(function (b) { return b.category; }).filter(Boolean))).sort();
    const topics = Array.from(new Set(db.books.map(function (b) { return b.topic; }).filter(Boolean))).sort();
    const genres = Array.from(new Set(db.books.map(function (b) { return b.genre; }).filter(Boolean).concat(['Académico', 'Divulgación', 'Ficción']))).sort();

    function update(key, value) {
      setForm(function (current) {
        const next = Object.assign({}, current);
        next[key] = value;
        return next;
      });
    }

    async function onImage(event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      setImageError('');
      setBusyImage(true);
      try {
        const dataUrl = await H.processImage(file, { width: 480, height: 640, quality: 0.85, maxMB: 5 });
        update('cover', dataUrl);
      } catch (err) {
        setImageError(err.message);
      } finally {
        setBusyImage(false);
      }
    }

    return html`<${ActionForm} title=${existing ? 'Editar libro' : 'Agregar libro'}
      onClose=${props.onClose} size="xl" submitLabel=${existing ? 'Guardar cambios' : 'Agregar al catálogo'}
      notice=${existing ? 'Libro actualizado.' : 'Libro agregado al catálogo.'}
      onSubmit=${function () {
        const payload = {
          title: form.title, author: form.author, category: form.category, topic: form.topic,
          genre: form.genre, description: form.description, copiesTotal: Number(form.copiesTotal),
          isbn: form.isbn, publisher: form.publisher, year: optionalNumber(form.year),
          pages: optionalNumber(form.pages), shelf: form.shelf, cover: form.cover
        };
        return existing
          ? B.services.updateBook(app.user.id, existing.id, payload)
          : B.services.createBook(app.user.id, payload);
      }}>
      <div className="book-detail" style=${{ gridTemplateColumns: '150px 1fr', alignItems: 'start' }}>
        <div>
          <div style=${{ width: '100%', maxWidth: '150px' }}>
            <${BookCover} book=${form} />
          </div>
          <label className=${'btn btn--secondary btn--sm mt-12' + (busyImage ? ' disabled' : '')} style=${{ width: '100%' }}>
            <${Icon} name="upload" size=${15} /> ${busyImage ? 'Procesando…' : 'Subir portada'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hide" onChange=${onImage} />
          </label>
          ${form.cover ? html`<button type="button" className="btn--link tiny mt-8" onClick=${function () { update('cover', null); }}>Quitar portada</button>` : null}
          <div className="photo-help">Vertical 480 × 640 px. JPG, PNG o WebP, máximo 5 MB.</div>
          ${imageError ? html`<div className="field-error mt-8">${imageError}</div>` : null}
        </div>

        <div className="form-section">
          <div className="form-grid">
            <div className="span-2">
              <${Field} label="Título" htmlFor="book-title" required>
                <input id="book-title" className="input" maxLength="200" value=${form.title}
                  onChange=${function (e) { update('title', e.target.value); }} />
              <//>
            </div>
            <div className="span-2">
              <${Field} label="Autor" htmlFor="book-author" required>
                <input id="book-author" className="input" maxLength="160" value=${form.author}
                  onChange=${function (e) { update('author', e.target.value); }} />
              <//>
            </div>
            <${Field} label="Categoría" htmlFor="book-category" required>
              <input id="book-category" className="input" list="book-categories" value=${form.category}
                onChange=${function (e) { update('category', e.target.value); }} placeholder="Tecnología" />
              <datalist id="book-categories">${categories.map(function (c) { return html`<option key=${c} value=${c}></option>`; })}</datalist>
            <//>
            <${Field} label="Tema" htmlFor="book-topic" required>
              <input id="book-topic" className="input" list="book-topics" value=${form.topic}
                onChange=${function (e) { update('topic', e.target.value); }} placeholder="Bases de datos" />
              <datalist id="book-topics">${topics.map(function (t) { return html`<option key=${t} value=${t}></option>`; })}</datalist>
            <//>
            <${Field} label="Género literario" htmlFor="book-genre" required>
              <select id="book-genre" className="select" value=${form.genre}
                onChange=${function (e) { update('genre', e.target.value); }}>
                ${genres.map(function (g) { return html`<option key=${g} value=${g}>${g}</option>`; })}
              </select>
            <//>
            <${Field} label="Ejemplares" htmlFor="book-copies" required
              hint=${existing ? 'No puede ser menor a los ejemplares comprometidos.' : 'Cantidad total de copias.'}>
              <input id="book-copies" className="input" type="number" min="0" max="999" value=${form.copiesTotal}
                onChange=${function (e) { update('copiesTotal', e.target.value); }} />
            <//>
            <div className="span-2">
              <${Field} label="Descripción" htmlFor="book-desc" required>
                <textarea id="book-desc" className="textarea" maxLength="1200" value=${form.description} rows="3"
                  onChange=${function (e) { update('description', e.target.value); }}></textarea>
              <//>
            </div>
            <${Field} label="ISBN" htmlFor="book-isbn" hint="10 o 13 dígitos. Opcional.">
              <input id="book-isbn" className="input" value=${form.isbn || ''}
                onChange=${function (e) { update('isbn', e.target.value); }} />
            <//>
            <${Field} label="Editorial" htmlFor="book-publisher">
              <input id="book-publisher" className="input" value=${form.publisher || ''}
                onChange=${function (e) { update('publisher', e.target.value); }} />
            <//>
            <${Field} label="Año" htmlFor="book-year">
              <input id="book-year" className="input" type="number" min="1400" max="2100" value=${form.year || ''}
                onChange=${function (e) { update('year', e.target.value); }} />
            <//>
            <${Field} label="Páginas" htmlFor="book-pages">
              <input id="book-pages" className="input" type="number" min="1" value=${form.pages || ''}
                onChange=${function (e) { update('pages', e.target.value); }} />
            <//>
            <div className="span-2">
              <${Field} label="Ubicación en estantería" htmlFor="book-shelf">
                <input id="book-shelf" className="input" value=${form.shelf || ''}
                  onChange=${function (e) { update('shelf', e.target.value); }} placeholder="Estante A-1" />
              <//>
            </div>
          </div>
        </div>
      </div>
    <//>`;
  }

  function AdminBooks() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const [query, setQuery] = usePersistentState('libros.query', '');
    const [showArchived, setShowArchived] = usePersistentState('libros.archivados', false);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [confirm, setConfirm] = useState(null);

    const books = useMemo(function () {
      return db.books.filter(function (book) {
        if (!showArchived && book.active === false) return false;
        return H.matches(query, [book.title, book.author, book.category, book.topic, book.isbn]);
      }).sort(function (a, b) { return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }); });
    }, [db, query, showArchived]);

    const columns = [
      {
        key: 'book', label: 'Libro',
        render: function (book) {
          return html`<div className="user-cell">
            <${BookCover} book=${book} small=${true} className="cover--xs" />
            <div className="user-cell-text">
              <div className="cell-title">${book.title}</div>
              <div className="cell-muted tiny">${book.author}</div>
            </div>
          </div>`;
        }
      },
      { key: 'category', label: 'Categoría', render: function (b) { return html`<div>${b.category}<div className="cell-muted tiny">${b.topic}</div></div>`; } },
      {
        key: 'copies', label: 'Ejemplares',
        render: function (book) {
          const available = B.services.availableCopies(db, book.id);
          return html`<div><strong>${available}</strong> de ${book.copiesTotal}<div className="cell-muted tiny">disponibles</div></div>`;
        }
      },
      {
        key: 'state', label: 'Estado',
        render: function (book) { return html`<${BookStateBadge} state=${B.services.bookState(db, book)} />`; }
      },
      {
        key: 'actions', label: 'Acciones', className: 'cell-actions',
        render: function (book) {
          return html`<div className="row" style=${{ gap: '4px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { setEditing(book); setFormOpen(true); }}>Editar</button>
            <button type="button" className="btn btn--ghost btn--sm"
              onClick=${function () { setConfirm(book); }}>
              ${book.active === false ? 'Restaurar' : 'Archivar'}
            </button>
          </div>`;
        }
      }
    ];

    return html`<div>
      <${PageHead} title="Libros"
        description="Agrega títulos, actualiza ejemplares y controla la disponibilidad del catálogo."
        actions=${html`<button type="button" className="btn btn--primary" onClick=${function () { setEditing(null); setFormOpen(true); }}>
          <${Icon} name="plus" size=${16} /> Agregar libro
        </button>`} />

      <div className="filters-bar">
        <div className="filter-search">
          <${Icon} name="search" size=${17} />
          <input className="input" type="search" value=${query} placeholder="Buscar por título, autor o ISBN"
            aria-label="Buscar libros" onChange=${function (e) { setQuery(e.target.value); }} />
        </div>
        <label className="checkbox" style=${{ whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked=${showArchived} onChange=${function (e) { setShowArchived(e.target.checked); }} />
          <span>Mostrar archivados</span>
        </label>
      </div>

      ${books.length === 0
        ? html`<${Empty} icon="bookOpen"
            title=${query ? 'Ningún título coincide con la búsqueda' : 'El catálogo está vacío'}
            message=${query ? 'Revisa la escritura o busca por ISBN.' : 'Agrega el primer libro para que los usuarios puedan solicitarlo.'}
            action=${query ? null : html`<button type="button" className="btn btn--primary"
              onClick=${function () { setEditing(null); setFormOpen(true); }}>Agregar libro</button>`} />`
        : html`<div className="panel" style=${{ overflow: 'hidden' }}>
            <${DataTable} columns=${columns} rows=${books} rowKey=${function (b) { return b.id; }} />
          </div>`}

      ${formOpen ? html`<${BookFormModal} key=${editing ? editing.id : 'new'} book=${editing}
        onClose=${function () { setFormOpen(false); setEditing(null); }} />` : null}

      ${confirm ? html`<${ConfirmAction}
        title=${confirm.active === false ? 'Restaurar libro' : 'Archivar libro'}
        subtitle=${confirm.title}
        onClose=${function () { setConfirm(null); }}
        notice=${confirm.active === false ? 'Libro restaurado en el catálogo.' : 'Libro archivado.'}
        tone=${confirm.active === false ? 'primary' : 'danger'}
        confirmLabel=${confirm.active === false ? 'Restaurar' : 'Archivar'}
        message=${confirm.active === false
          ? 'El libro volverá a mostrarse en el catálogo y podrá solicitarse nuevamente.'
          : 'El libro dejará de mostrarse en el catálogo. No se elimina ningún dato y puedes restaurarlo después. Solo es posible si no tiene préstamos o solicitudes activas.'}
        onConfirm=${function () { return B.services.setBookActive(app.user.id, confirm.id, confirm.active === false); }} />` : null}
    </div>`;
  }

  B.ui.AdminBooks = AdminBooks;
})(window);
