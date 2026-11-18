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
  function AdminRequests() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const [status, setStatus] = usePersistentState('solicitudes.status', 'pendiente');
    const [query, setQuery] = usePersistentState('solicitudes.query', '');
    const [modal, setModal] = useState(null);
    const [detail, setDetail] = useState(null);

    const rows = useMemo(function () {
      return db.loans.filter(function (loan) {
        if (status !== 'todas' && loan.status !== status) return false;
        if (!query) return true;
        const book = findBook(db, loan.bookId) || {};
        const user = findUser(db, loan.userId) || {};
        return H.matches(query, [loan.code, book.title, book.author, user.name, user.matricula, user.email]);
      }).sort(function (a, b) { return new Date(b.requestedAt) - new Date(a.requestedAt); });
    }, [db, status, query]);

    const columns = [
      {
        key: 'book', label: 'Libro',
        render: function (loan) {
          const book = findBook(db, loan.bookId);
          return html`<div>
            <div className="cell-title">${book ? book.title : 'Libro'}</div>
            <div className="cell-muted tiny">Folio ${loan.code}</div>
          </div>`;
        }
      },
      {
        key: 'user', label: 'Usuario',
        render: function (loan) {
          const user = findUser(db, loan.userId);
          return html`<div className="user-cell">
            <${Avatar} user=${user || {}} size="sm" />
            <div className="user-cell-text">
              <div className="user-cell-name">${user ? user.name : '—'}</div>
              <div className="user-cell-sub">${user ? (user.matricula || B.data.USER_TYPES[user.type].short) : ''}</div>
            </div>
          </div>`;
        }
      },
      { key: 'pickup', label: 'Recogida', className: 'cell-nowrap', render: function (l) { return H.formatDate(l.pickupDate); } },
      {
        key: 'due', label: 'Devolución', className: 'cell-nowrap',
        render: function (l) {
          const late = lateDays(l);
          return html`<div className="nowrap">${H.formatDate(l.dueDate)}${late > 0 ? html`<div className="tiny loan-late">${late} ${H.plural(late, 'día', 'días')} de retraso</div>` : null}</div>`;
        }
      },
      {
        key: 'status', label: 'Estado',
        render: function (l) {
          return html`<div><${StatusBadge} status=${l.status} />
            ${l.status === 'vencido' && l.warningCount ? html`<div className="cell-muted tiny">Aviso ${l.warningCount} de ${db.settings.warningLimit}</div>` : null}
            ${l.settledAt ? html`<div className="cell-muted tiny">Multa cubierta</div>` : null}
          </div>`;
        }
      },
      {
        key: 'actions', label: 'Acciones', className: 'cell-actions',
        render: function (loan) {
          return html`<div className="row" style=${{ gap: '4px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            ${loan.status === 'pendiente' ? html`
              <button type="button" className="btn btn--success btn--sm" onClick=${function () { setModal({ type: 'approve', loan: loan }); }}>Aprobar</button>
              <button type="button" className="btn btn--danger-quiet btn--sm" onClick=${function () { setModal({ type: 'reject', loan: loan }); }}>Rechazar</button>
            ` : null}
            ${loan.status === 'aprobado' || loan.status === 'listo' ? html`
              <button type="button" className="btn btn--primary btn--sm" onClick=${function () { setModal({ type: 'deliver', loan: loan }); }}>Entregar</button>
            ` : null}
            ${loan.status === 'entregado' || loan.status === 'vencido' ? html`
              <button type="button" className="btn btn--primary btn--sm" onClick=${function () { setModal({ type: 'return', loan: loan }); }}>Devolver</button>
              <button type="button" className="btn btn--danger-quiet btn--sm" onClick=${function () { setModal({ type: 'lost', loan: loan }); }}>No devuelto</button>
            ` : null}
            ${loan.status === 'extraviado' ? html`
              <button type="button" className="btn btn--secondary btn--sm" onClick=${function () { setModal({ type: 'return', loan: loan }); }}>Registrar recuperación</button>
            ` : null}
            ${loan.status === 'pendiente' || loan.status === 'aprobado' || loan.status === 'listo' ? html`
              <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { setModal({ type: 'cancel', loan: loan }); }}>Cancelar</button>
            ` : null}
            <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { setDetail(loan); }}>Detalle</button>
          </div>`;
        }
      }
    ];

    const counts = {};
    db.loans.forEach(function (l) { counts[l.status] = (counts[l.status] || 0) + 1; });

    function closeAll() { setModal(null); setDetail(null); }

    return html`<div>
      <${PageHead} title="Solicitudes y préstamos"
        description="Autoriza solicitudes, registra la entrega en mostrador y confirma las devoluciones."
        actions=${html`<button type="button" className="btn btn--secondary" disabled=${rows.length === 0}
          onClick=${function () { exportCSV('prestamos', LOAN_EXPORT_HEADERS, loanRowsForExport(db, rows)); app.notify('Se descargó la lista en CSV.', 'success'); }}>
          <${Icon} name="download" size=${16} /> Exportar lista
        </button>`} />

      <div className="filters-bar">
        <div className="filter-search">
          <${Icon} name="search" size=${17} />
          <input className="input" type="search" value=${query} placeholder="Buscar por folio, libro o usuario"
            aria-label="Buscar solicitudes" onChange=${function (e) { setQuery(e.target.value); }} />
        </div>
        <select className="select" value=${status} aria-label="Filtrar por estado"
          onChange=${function (e) { setStatus(e.target.value); }}>
          <option value="todas">Todos los estados</option>
          ${Object.keys(B.services.STATUS).map(function (key) {
            return html`<option key=${key} value=${key}>${B.services.STATUS[key]}${counts[key] ? ' (' + counts[key] + ')' : ''}</option>`;
          })}
        </select>
      </div>

      ${rows.length === 0
        ? html`<${Empty} icon="clipboard"
            title=${query ? 'Ninguna solicitud coincide con la búsqueda' : status === 'pendiente' ? 'No hay solicitudes por revisar' : 'No hay préstamos en este estado'}
            message=${status === 'todas' ? 'Prueba con otro folio, libro o nombre.' : 'Cambia el filtro de estado para ver el resto de los préstamos.'}
            action=${status !== 'todas' || query ? html`<button type="button" className="btn btn--secondary"
              onClick=${function () { setStatus('todas'); setQuery(''); }}>Ver todos los préstamos</button>` : null} />`
        : html`<div className="panel" style=${{ overflow: 'hidden' }}>
            <${DataTable} columns=${columns} rows=${rows} rowKey=${function (l) { return l.id; }} />
          </div>`}

      ${modal && modal.type === 'approve' ? html`<${ConfirmAction}
        title="Aprobar solicitud" subtitle=${modal.loan.code}
        onClose=${closeAll} notice="Solicitud aprobada."
        message=${'Se reservará un ejemplar para ' + (findUser(db, modal.loan.userId) || {}).name + '. La recogida está prevista para el ' + H.formatDate(modal.loan.pickupDate) + '.'}
        note=${html`<div className="callout callout--info mb-16">
          <${Icon} name="info" size=${18} />
          <div>Al aprobar, el ejemplar queda apartado. Verifica que el usuario esté activo antes de continuar.</div>
        </div>`}
        onConfirm=${function () { return B.services.approveLoan(app.user.id, modal.loan.id); }} />` : null}

      ${modal && modal.type === 'reject' ? html`<${ReasonAction}
        title="Rechazar solicitud" subtitle=${modal.loan.code}
        onClose=${closeAll} notice="Solicitud rechazada."
        label="Motivo del rechazo" submitLabel="Rechazar solicitud"
        onSubmit=${function (reason) { return B.services.rejectLoan(app.user.id, modal.loan.id, reason); }} />` : null}

      ${modal && modal.type === 'cancel' ? html`<${ReasonAction}
        title="Cancelar solicitud" subtitle=${modal.loan.code}
        onClose=${closeAll} notice="Solicitud cancelada y ejemplar liberado."
        label="Motivo de la cancelación" submitLabel="Cancelar solicitud"
        onSubmit=${function (reason) { return B.services.cancelLoan(app.user.id, modal.loan.id, reason); }} />` : null}

      ${modal && modal.type === 'deliver' ? html`<${DeliverModal} loan=${modal.loan} onClose=${closeAll} />` : null}
      ${modal && modal.type === 'return' ? html`<${ReturnModal} loan=${modal.loan} onClose=${closeAll} />` : null}
      ${modal && modal.type === 'lost' ? html`<${LostModal} loan=${modal.loan} onClose=${closeAll} />` : null}

      ${detail ? html`<${B.ui.LoanDetailModal} loan=${detail} onClose=${function () { setDetail(null); }}
        footer=${html`<button type="button" className="btn btn--secondary" onClick=${function () { setDetail(null); }}>Cerrar</button>`} />` : null}
    </div>`;
  }

  function DeliverModal(props) {
    const state = useDb();
    const db = state.db;
    const app = useApp();
    const loan = props.loan;
    const user = findUser(db, loan.userId);
    const book = findBook(db, loan.bookId);
    const [confirmed, setConfirmed] = useState(false);
    const [due, setDue] = useState(loan.dueDate >= todayISO() ? loan.dueDate : H.addDays(todayISO(), db.settings.loanDays));
    const [notes, setNotes] = useState('');
    const dueMax = H.addDays(todayISO(), db.settings.loanDays);

    return html`<${ActionForm} title="Registrar entrega física"
      subtitle=${'Folio ' + loan.code + ' · ' + (book ? book.title : '')}
      onClose=${props.onClose} notice="Entrega registrada y disponibilidad actualizada."
      submitLabel="Confirmar entrega" size="wide"
      onSubmit=${function () {
        return B.services.deliverLoan(app.user.id, loan.id, {
          identityConfirmed: confirmed, dueDate: due, notes: notes
        });
      }}>
      <div className="panel panel--flat mb-16">
        <div className="panel-body" style=${{ padding: '14px 16px' }}>
          <div className="row row-top">
            <${Avatar} user=${user || {}} size="md" />
            <div className="grow">
              <div className="strong">${user ? user.name : 'Usuario'}</div>
              <div className="small muted">${user ? B.data.USER_TYPES[user.type].label : ''}</div>
              <dl className="detail-grid mt-8">
                <div><div className="detail-label">Matrícula</div><div className="detail-value">${user && user.matricula ? user.matricula : 'No aplica'}</div></div>
                <div><div className="detail-label">Institución</div><div className="detail-value">${user && user.institution ? user.institution : 'Institución propia'}</div></div>
                <div><div className="detail-label">Identificación</div><div className="detail-value">${user && user.idType ? user.idType + ' ' + user.idNumber : 'Credencial institucional'}</div></div>
                <div><div className="detail-label">Correo</div><div className="detail-value">${user ? user.email : '—'}</div></div>
              </dl>
            </div>
          </div>
        </div>
      </div>

      <div className="callout callout--warn mb-16">
        <${Icon} name="shield" size=${18} />
        <div>Confirma que la persona que recoge el libro coincide con los datos registrados y que presentó su identificación. Esta verificación queda registrada en el historial.</div>
      </div>

      <${Field} label="Fecha límite de devolución" htmlFor="deliver-due" required
        hint=${'Máximo permitido: ' + H.formatDate(dueMax) + '.'}>
        <input id="deliver-due" className="input" type="date" value=${due}
          min=${todayISO()} max=${dueMax}
          onChange=${function (e) { if (H.isValidISODate(e.target.value)) setDue(e.target.value); }} />
      <//>

      <${Field} label="Notas de entrega" htmlFor="deliver-notes" hint="Opcional. Condición del ejemplar, incidencias, etc.">
        <textarea id="deliver-notes" className="textarea" value=${notes}
          onChange=${function (e) { setNotes(e.target.value); }}></textarea>
      <//>

      <label className="checkbox mt-16">
        <input type="checkbox" checked=${confirmed} onChange=${function (e) { setConfirmed(e.target.checked); }} />
        <span>Verifiqué la identidad y la matrícula del usuario. La entrega corresponde a la persona registrada.</span>
      </label>
    <//>`;
  }

  function ReturnModal(props) {
    const state = useDb();
    const db = state.db;
    const app = useApp();
    const loan = props.loan;
    const user = findUser(db, loan.userId);
    const book = findBook(db, loan.bookId);
    const late = Math.max(0, H.daysBetween(loan.dueDate, todayISO()));
    const recovering = loan.status === 'extraviado';
    const [condition, setCondition] = useState('Buen estado');
    const [notes, setNotes] = useState('');

    return html`<${ActionForm} title=${recovering ? 'Registrar ejemplar recuperado' : 'Registrar devolución'}
      subtitle=${'Folio ' + loan.code + ' · ' + (book ? book.title : '')}
      onClose=${props.onClose} notice="Devolución registrada. El ejemplar vuelve al catálogo."
      submitLabel="Confirmar devolución" size="wide"
      onSubmit=${function () {
        return B.services.returnLoan(app.user.id, loan.id, { condition: condition, notes: notes });
      }}>
      <div className="detail-grid mb-16">
        <div><div className="detail-label">Usuario</div><div className="detail-value">${user ? user.name : '—'}</div></div>
        <div><div className="detail-label">Fecha comprometida</div><div className="detail-value">${H.formatDate(loan.dueDate)}</div></div>
        <div><div className="detail-label">Fecha de devolución</div><div className="detail-value">${H.formatDate(todayISO())}</div></div>
        <div><div className="detail-label">Retraso</div><div className="detail-value" style=${{ color: late > 0 ? 'var(--red)' : 'var(--green)' }}>
          ${late > 0 ? late + ' ' + H.plural(late, 'día', 'días') : 'Sin retraso'}
        </div></div>
      </div>

      ${recovering ? html`<div className="callout callout--info mb-16">
        <${Icon} name="info" size=${18} />
        <div>Este ejemplar estaba reportado como no devuelto. Al registrarlo vuelve al inventario y, si era el único pendiente del usuario, su cuenta se reactiva.</div>
      </div>` : null}

      ${!recovering && late >= db.settings.graceDays && !loan.warningIssued ? html`<div className="callout callout--warn mb-16">
        <${Icon} name="alert" size=${18} />
        <div>La devolución está fuera del periodo de tolerancia. El sistema registrará una advertencia al usuario.</div>
      </div>` : null}

      <div className="form-grid">
        <${Field} label="Condición del ejemplar" htmlFor="return-condition" required>
          <select id="return-condition" className="select" value=${condition}
            onChange=${function (e) { setCondition(e.target.value); }}>
            <option>Buen estado</option>
            <option>Con desgaste normal</option>
            <option>Dañado</option>
            <option>Incompleto</option>
          </select>
        <//>
        <div></div>
        <div className="span-2">
          <${Field} label="Notas" htmlFor="return-notes" hint="Opcional. Describe daños o incidencias.">
            <textarea id="return-notes" className="textarea" value=${notes}
              onChange=${function (e) { setNotes(e.target.value); }}></textarea>
          <//>
        </div>
      </div>
    <//>`;
  }

  function LostModal(props) {
    const app = useApp();
    const [notes, setNotes] = useState('');
    return html`<${ActionForm} title="Reportar ejemplar no devuelto"
      subtitle=${'Folio ' + props.loan.code}
      onClose=${props.onClose} tone="danger"
      notice="Préstamo marcado como no devuelto."
      submitLabel="Marcar como no devuelto"
      onSubmit=${function () { return B.services.markLoanLost(app.user.id, props.loan.id, notes); }}>
      <div className="callout callout--danger mb-16">
        <${Icon} name="alert" size=${20} />
        <div>
          <strong>Esta acción tiene consecuencias</strong>
          El ejemplar se descuenta del inventario, se registra una advertencia y la cuenta del usuario queda suspendida. Solo debe usarse cuando el libro no fue devuelto.
        </div>
      </div>
      <${Field} label="Observaciones" htmlFor="lost-notes" hint="Describe las gestiones realizadas para recuperar el ejemplar.">
        <textarea id="lost-notes" className="textarea" value=${notes}
          onChange=${function (e) { setNotes(e.target.value); }}></textarea>
      <//>
    <//>`;
  }

  B.ui.AdminRequests = AdminRequests;
})(window);
