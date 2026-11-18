/* Catálogo, detalle de libro y formulario de solicitud de préstamo. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const React = global.React;
  const html = B.ui.html;
  const { useState, useMemo } = React;
  const { Icon, BookCover, PageHead, Modal, Field, Empty, Badge, BookStateBadge, useApp, useDb, usePersistentState } = B.ui;

  function BookDetailModal(props) {
    const app = useApp();
    const state = useDb();
    if (!props.book) return null;
    const db = state.db;
    // Se lee el registro vigente: la disponibilidad puede cambiar con la ventana abierta.
    const book = db.books.find(function (b) { return b.id === props.book.id; }) || props.book;
    const user = app.user;
    const available = B.services.availableCopies(db, book.id);
    const stateLabel = B.services.bookState(db, book);
    const eligibility = user && user.role !== 'admin'
      ? B.services.canRequestInfo(db, user, book.id)
      : { ok: false, message: 'Las cuentas administrativas gestionan el catálogo desde el panel de libros.' };

    return html`<${Modal} open=${true} onClose=${props.onClose} size="wide"
      title=${book.title} subtitle=${book.author}>
      <div className="book-detail">
        <div>
          <${BookCover} book=${book} />
          <div className="mt-12 center">
            <${BookStateBadge} state=${stateLabel} />
          </div>
        </div>
        <div>
          <div className="row wrap" style=${{ gap: '6px' }}>
            <${Badge} tone="neutral">${book.category}<//>
            <${Badge} tone="outline">${book.genre}<//>
          </div>
          <p className="desc">${book.description}</p>
          <dl className="meta-grid">
            <div className="meta-item"><dt>Tema</dt><dd>${book.topic}</dd></div>
            <div className="meta-item"><dt>Categoría</dt><dd>${book.category}</dd></div>
            <div className="meta-item"><dt>Disponibilidad</dt><dd>${available} de ${book.copiesTotal} ejemplares</dd></div>
            <div className="meta-item"><dt>Ubicación</dt><dd>${book.shelf || 'No registrada'}</dd></div>
            <div className="meta-item"><dt>Editorial</dt><dd>${book.publisher || 'No registrada'}</dd></div>
            <div className="meta-item"><dt>Año</dt><dd>${book.year || 'No registrado'}</dd></div>
            ${book.isbn ? html`<div className="meta-item"><dt>ISBN</dt><dd>${book.isbn}</dd></div>` : null}
            ${book.pages ? html`<div className="meta-item"><dt>Páginas</dt><dd>${book.pages}</dd></div>` : null}
          </dl>

          ${user && user.role !== 'admin' && !eligibility.ok
            ? html`<div className="callout callout--warn mt-16">
                <${Icon} name="info" size=${18} />
                <div>${eligibility.message}</div>
              </div>`
            : null}

          ${user && user.role === 'admin'
            ? html`<div className="callout callout--info mt-16">
                <${Icon} name="info" size=${18} />
                <div>Para modificar ejemplares, portada o estado de este título, usa la sección Libros del panel administrativo.</div>
              </div>`
            : null}
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn--secondary" onClick=${props.onClose}>Cerrar</button>
        ${user && user.role !== 'admin' ? html`<button type="button" className="btn btn--primary"
          disabled=${!eligibility.ok}
          onClick=${function () { props.onRequest(book); }}>
          <${Icon} name="bookMarked" size=${16} /> Solicitar préstamo
        </button>` : null}
      </div>
    <//>`;
  }

  function RequestLoanModal(props) {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const settings = db.settings;
    const book = props.book;
    const today = H.todayISO();
    const maxPickup = H.addDays(today, settings.pickupWindowDays);
    const [pickup, setPickup] = useState(today);
    const [due, setDue] = useState(H.addDays(today, settings.loanDays));
    const [accepted, setAccepted] = useState(false);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [requestKey] = useState(function () { return H.uid('req'); });

    if (!book) return null;

    const dueMin = H.addDays(pickup, 1);
    const dueMax = H.addDays(pickup, settings.loanDays);
    const span = H.daysBetween(pickup, due);
    const limit = B.services.limitInfo(db, app.user);
    const eligibility = B.services.canRequestInfo(db, app.user, book.id);
    const available = B.services.availableCopies(db, book.id);

    function changePickup(value) {
      if (!H.isValidISODate(value)) return;
      setPickup(value);
      const minimum = H.addDays(value, 1);
      const maximum = H.addDays(value, settings.loanDays);
      if (due < minimum) setDue(minimum);
      if (due > maximum) setDue(maximum);
    }

    async function submit(event) {
      if (event) event.preventDefault();
      if (saving) return;
      setError('');
      if (!accepted) {
        setError('Confirma tu compromiso de devolver el libro en la fecha indicada.');
        return;
      }
      setSaving(true);
      try {
        await B.services.requestLoan(app.user.id, {
          bookId: book.id,
          pickupDate: pickup,
          dueDate: due,
          requestKey: requestKey
        });
        app.notify('Solicitud registrada. Te avisaremos cuando sea autorizada.', 'success');
        props.onClose();
        app.navigate('prestamos');
      } catch (err) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
    }

    return html`<${Modal} open=${true} onClose=${props.onClose} size="wide"
      title="Solicitar préstamo"
      subtitle=${'«' + book.title + '» · ' + available + ' ejemplares disponibles'}>
      <form onSubmit=${submit} noValidate>
        ${!eligibility.ok ? html`<div className="callout callout--warn mb-16">
          <${Icon} name="alert" size=${18} />
          <div>${eligibility.message}</div>
        </div>` : null}
        ${error ? html`<div className="callout callout--danger mb-16">
          <${Icon} name="alert" size=${18} />
          <div>${error}</div>
        </div>` : null}

        <div className="callout callout--info mb-16">
          <${Icon} name="calendar" size=${18} />
          <div>
            <strong>Plazo máximo: ${settings.loanDays} días</strong>
            Elige la fecha en que recogerás el libro y la fecha en que lo devolverás. La fecha límite se calcula automáticamente.
          </div>
        </div>

        <div className="form-grid">
          <${Field} label="Fecha de recogida" htmlFor="loan-pickup" required
            hint=${'Disponible del ' + H.formatDate(today) + ' al ' + H.formatDate(maxPickup) + '.'}>
            <input id="loan-pickup" className="input" type="date" value=${pickup}
              min=${today} max=${maxPickup}
              onChange=${function (e) { changePickup(e.target.value); }} />
          <//>
          <${Field} label="Fecha de devolución" htmlFor="loan-due" required
            hint=${'Máximo ' + settings.loanDays + ' días después de la recogida.'}>
            <input id="loan-due" className="input" type="date" value=${due}
              min=${dueMin} max=${dueMax}
              onChange=${function (e) { if (H.isValidISODate(e.target.value)) setDue(e.target.value); }} />
          <//>
        </div>

        <div className="panel panel--flat mt-16">
          <div className="panel-body" style=${{ padding: '14px 16px' }}>
            <div className="row between wrap">
              <div>
                <div className="detail-label">Fecha límite de devolución</div>
                <div className="detail-value strong">${H.formatDate(due, { long: true })}</div>
              </div>
              <div className="text-right">
                <div className="detail-label">Plazo seleccionado</div>
                <div className="detail-value strong">${span} ${H.plural(span, 'día', 'días')}</div>
              </div>
            </div>
            <hr className="rule" />
            <div className="row between wrap small">
              <span className="muted">Límite de préstamo de tu cuenta</span>
              <span><strong>${limit.used} de ${limit.limit}</strong> libros en uso</span>
            </div>
            <div className="progress mt-8">
              <span style=${{ width: Math.min(100, (limit.used / Math.max(1, limit.limit)) * 100) + '%' }}></span>
            </div>
          </div>
        </div>

        <div className="callout callout--info mt-16">
          <${Icon} name="idCard" size=${18} />
          <div>
            <strong>Al recoger el libro</strong>
            ${app.user.type === 'visitante'
              ? 'Presenta ' + (settings.visitanteIdNote || 'una identificación oficial vigente') + '.'
              : app.user.type === 'externa'
                ? 'Presenta tu credencial escolar vigente de ' + (app.user.institution || 'tu institución') + ' y una identificación oficial.'
                : 'Presenta tu credencial de estudiante y una identificación oficial. La biblioteca verificará tu matrícula.'}
          </div>
        </div>

        <label className="checkbox mt-16">
          <input type="checkbox" checked=${accepted} onChange=${function (e) { setAccepted(e.target.checked); }} />
          <span>Me comprometo a devolver el ejemplar a más tardar el ${H.formatDate(due)} y entiendo que los retrasos generan advertencias.</span>
        </label>

        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick=${props.onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled=${saving || !eligibility.ok}>
            ${saving ? 'Registrando…' : 'Confirmar solicitud'}
          </button>
        </div>
      </form>
    <//>`;
  }

  function RecommendationStrip(props) {
    const recommendations = props.items || [];
    if (!recommendations.length) return null;
    return html`<section>
      <div className="section-head">
        <div>
          <h2>Recomendados para ti</h2>
          <p className="small muted">A partir de los temas y autores que has pedido.</p>
        </div>
      </div>
      <div className="rec-grid">
        ${recommendations.map(function (item) {
          return html`<button key=${item.book.id} type="button" className="rec-card"
            onClick=${function () { props.onOpen(item.book); }}>
            <${BookCover} book=${item.book} small=${true} />
            <span className="rec-info">
              <span className="book-title">${item.book.title}</span>
              <span className="book-author">${item.book.author}</span>
              <span className="rec-reason">${item.reason}</span>
            </span>
          </button>`;
        })}
      </div>
    </section>`;
  }

  function CatalogView() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const user = app.user;
    // Los filtros se conservan al salir del catálogo y volver.
    const [query, setQuery] = usePersistentState('catalogo.query', '');
    const [category, setCategory] = usePersistentState('catalogo.category', '');
    const [topic, setTopic] = usePersistentState('catalogo.topic', '');
    const [genre, setGenre] = usePersistentState('catalogo.genre', '');
    const [availability, setAvailability] = usePersistentState('catalogo.availability', '');
    const [sort, setSort] = usePersistentState('catalogo.sort', 'titulo');
    const [detail, setDetail] = useState(null);
    const [requestBook, setRequestBook] = useState(null);

    const facets = useMemo(function () { return B.services.catalogFacets(); }, [db]);
    const results = useMemo(function () {
      return B.services.filterBooks({
        query: query, category: category, topic: topic, genre: genre,
        availability: availability, sort: sort
      });
    }, [db, query, category, topic, genre, availability, sort]);

    const recommendations = useMemo(function () {
      if (!user || user.role === 'admin') return [];
      return B.services.recommendations(user.id, 3);
    }, [db, user]);

    const hasFilters = query || category || topic || genre || availability;

    function clearFilters() {
      setQuery(''); setCategory(''); setTopic(''); setGenre(''); setAvailability('');
    }

    return html`<div>
      <${PageHead} title="Catálogo"
        description="Busca por título, autor, tema o ISBN y filtra por categoría, género y disponibilidad."
        actions=${user.role === 'admin' ? html`<button type="button" className="btn btn--primary"
          onClick=${function () { app.navigate('admin-libros'); }}>
          <${Icon} name="settings" size=${16} /> Administrar libros
        </button>` : null} />

      ${!hasFilters && recommendations.length
        ? html`<${RecommendationStrip} items=${recommendations}
            onOpen=${function (book) { setDetail(book); }} />`
        : null}

      <div className="catalog-toolbar">
        <div className="search-box">
          <${Icon} name="search" size=${18} />
          <input className="input" type="search" value=${query} placeholder="Buscar por título, autor, tema o ISBN"
            aria-label="Buscar libros" onChange=${function (e) { setQuery(e.target.value); }} />
        </div>
        <select className="select toolbar-select" value=${sort} aria-label="Ordenar catálogo"
          onChange=${function (e) { setSort(e.target.value); }}>
          <option value="titulo">Título A–Z</option>
          <option value="recientes">Agregados recientemente</option>
          <option value="autor">Autor A–Z</option>
          <option value="disponibles">Disponibilidad</option>
        </select>
      </div>

      <div className="filters-bar">
        <select className="select" value=${category} aria-label="Filtrar por categoría"
          onChange=${function (e) { setCategory(e.target.value); setTopic(''); }}>
          <option value="">Todas las categorías</option>
          ${facets.categories.map(function (item) {
            return html`<option key=${item.value} value=${item.value}>${item.value} (${item.count})</option>`;
          })}
        </select>
        <select className="select" value=${topic} aria-label="Filtrar por tema"
          onChange=${function (e) { setTopic(e.target.value); }}>
          <option value="">Todos los temas</option>
          ${facets.topics
            .filter(function (item) {
              return !category || B.store.getDb().books.some(function (b) {
                return b.category === category && b.topic === item.value && b.active !== false;
              });
            })
            .map(function (item) {
              return html`<option key=${item.value} value=${item.value}>${item.value}</option>`;
            })}
        </select>
        <select className="select" value=${genre} aria-label="Filtrar por género"
          onChange=${function (e) { setGenre(e.target.value); }}>
          <option value="">Todos los géneros</option>
          ${facets.genres.map(function (item) {
            return html`<option key=${item.value} value=${item.value}>${item.value}</option>`;
          })}
        </select>
        <select className="select" value=${availability} aria-label="Filtrar por disponibilidad"
          onChange=${function (e) { setAvailability(e.target.value); }}>
          <option value="">Cualquier disponibilidad</option>
          <option value="disponibles">Solo disponibles</option>
          <option value="agotados">Sin ejemplares</option>
        </select>
        ${hasFilters ? html`<button type="button" className="chip chip-clear" onClick=${clearFilters}>Limpiar filtros</button>` : null}
      </div>

      <div className="row between wrap mb-16">
        <p className="small muted" aria-live="polite">${results.length} ${H.plural(results.length, 'título', 'títulos')}${hasFilters ? ' con estos filtros' : ' en el catálogo'}</p>
      </div>

      ${results.length === 0
        ? (hasFilters
          ? html`<${Empty} icon="search" title="Ningún libro coincide con la búsqueda"
              message="Prueba con otra palabra, busca por ISBN o quita los filtros."
              action=${html`<button type="button" className="btn btn--secondary" onClick=${clearFilters}>Quitar filtros</button>`} />`
          : html`<${Empty} icon="bookOpen" title="El catálogo aún no tiene libros"
              message=${user.role === 'admin' ? 'Agrega el primer título desde la sección Libros.' : 'La biblioteca todavía no ha registrado su acervo.'} />`)
        : html`<div className="book-grid">
            ${results.map(function (item) {
              const book = item.book;
              return html`<article key=${book.id} className="book-card">
                <button type="button" className="book-hit" onClick=${function () { setDetail(book); }}
                  aria-label=${'Ver detalles de ' + book.title + ', de ' + book.author}>
                  <${BookCover} book=${book} />
                  <span className="book-body">
                    <span className="book-title">${book.title}</span>
                    <span className="book-author">${book.author}</span>
                    <span className="book-meta">${book.category}${book.year ? ', ' + book.year : ''}</span>
                    <span className=${'availability' + (item.available === 0 ? ' is-out' : '')}>
                      ${item.available === 0
                        ? 'Sin ejemplares por ahora'
                        : item.available + ' de ' + book.copiesTotal + ' ' + H.plural(Number(book.copiesTotal), 'disponible', 'disponibles')}
                    </span>
                  </span>
                </button>
              </article>`;
            })}
          </div>`}

      <${BookDetailModal} book=${detail} onClose=${function () { setDetail(null); }}
        onRequest=${function (book) { setDetail(null); setRequestBook(book); }} />
      ${requestBook ? html`<${RequestLoanModal} book=${requestBook}
        onClose=${function () { setRequestBook(null); }} />` : null}
    </div>`;
  }

  B.ui.CatalogView = CatalogView;
  B.ui.BookDetailModal = BookDetailModal;
  B.ui.RequestLoanModal = RequestLoanModal;
})(window);
