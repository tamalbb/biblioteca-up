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
  function AdminHistory() {
    const state = useDb();
    const db = state.db;
    const [tab, setTab] = usePersistentState('historial.tab', 'operaciones');
    const [query, setQuery] = usePersistentState('historial.query', '');
    const [limit, setLimit] = useState(100);
    // El historial completo solo se descarga al consultar esta sección.
    const [fullAudit, setFullAudit] = useState(null);
    const [auditError, setAuditError] = useState('');

    React.useEffect(function () {
      let active = true;
      B.store.loadAudit().then(function (items) {
        if (!active) return;
        setFullAudit(items);
        setAuditError('');
      }, function (err) {
        if (active) setAuditError(err.message);
      });
      return function () { active = false; };
    }, [db.revision]);

    const audit = useMemo(function () { return B.services.auditLog(query, fullAudit || db.audit); }, [db, query, fullAudit]);
    const auditCount = fullAudit ? fullAudit.length : db.auditTotal;
    const delays = useMemo(function () {
      return db.loans.filter(function (loan) {
        if (loan.status === 'vencido' || loan.lateDaysAtReturn > 0) return true;
        return loan.wasLate;
      }).sort(function (a, b) { return new Date(b.returnedAt || b.requestedAt) - new Date(a.returnedAt || a.requestedAt); });
    }, [db]);
    const warnings = useMemo(function () {
      const list = [];
      db.users.forEach(function (user) {
        (user.warnings || []).forEach(function (warning) {
          list.push({ user: user, warning: warning });
        });
      });
      return list.sort(function (a, b) { return new Date(b.warning.createdAt) - new Date(a.warning.createdAt); });
    }, [db]);

    const delayColumns = [
      {
        key: 'user', label: 'Usuario',
        render: function (loan) {
          const user = findUser(db, loan.userId);
          return html`<div className="user-cell">
            <${Avatar} user=${user || {}} size="sm" />
            <div className="user-cell-text"><div className="user-cell-name">${user ? user.name : '—'}</div><div className="user-cell-sub">${user && user.matricula ? user.matricula : ''}</div></div>
          </div>`;
        }
      },
      { key: 'book', label: 'Libro', render: function (loan) { const book = findBook(db, loan.bookId); return book ? book.title : '—'; } },
      { key: 'due', label: 'Fecha límite', render: function (loan) { return H.formatDate(loan.dueDate); } },
      { key: 'late', label: 'Retraso', render: function (loan) { const days = lateDays(loan); return html`<span className="loan-late">${days} ${H.plural(days, 'día', 'días')}</span>`; } },
      { key: 'status', label: 'Estado', render: function (loan) { return html`<${StatusBadge} status=${loan.status} />`; } }
    ];

    return html`<div>
      <${PageHead} title="Historial"
        description="Consulta las operaciones del personal, los retrasos y las advertencias registradas." />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected=${tab === 'operaciones'}
          className=${'tab' + (tab === 'operaciones' ? ' is-active' : '')} onClick=${function () { setTab('operaciones'); }}>
          Operaciones <span className="tab-count">${auditCount}</span>
        </button>
        <button type="button" role="tab" aria-selected=${tab === 'retrasos'}
          className=${'tab' + (tab === 'retrasos' ? ' is-active' : '')} onClick=${function () { setTab('retrasos'); }}>
          Retrasos y advertencias <span className="tab-count">${delays.length}</span>
        </button>
      </div>

      ${tab === 'operaciones' ? html`<div>
        ${!fullAudit ? html`<div className=${'callout mb-16 callout--' + (auditError ? 'danger' : 'info')} role="status">
          <${Icon} name=${auditError ? 'alert' : 'clock'} size=${18} />
          <div>${auditError
            ? 'No se pudo cargar el historial completo: ' + auditError + ' Se muestran solo las operaciones recientes.'
            : 'Cargando el historial completo. Mientras tanto se muestran las operaciones recientes.'}</div>
        </div>` : null}
        <div className="filters-bar">
          <div className="filter-search">
            <${Icon} name="search" size=${17} />
            <input className="input" type="search" value=${query} placeholder="Buscar por acción, responsable o detalle"
              aria-label="Buscar en el historial" onChange=${function (e) { setQuery(e.target.value); setLimit(100); }} />
          </div>
          <button type="button" className="btn btn--secondary" disabled=${!fullAudit || audit.length === 0}
            onClick=${function () {
              exportCSV('historial', ['Fecha', 'Responsable', 'Acción', 'Detalle'], audit.map(function (item) {
                return [H.formatDateTime(item.at), item.actorName, item.action, item.detail];
              }));
            }}>
            <${Icon} name="download" size=${16} /> Exportar
          </button>
        </div>
        ${audit.length === 0
          ? html`<${Empty} icon="history" title="Sin movimientos" message="No hay operaciones que coincidan con la búsqueda." />`
          : html`<div className="panel" style=${{ overflow: 'hidden' }}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Fecha</th><th>Responsable</th><th>Acción</th><th>Detalle</th></tr></thead>
                  <tbody>
                    ${audit.slice(0, limit).map(function (item) {
                      return html`<tr key=${item.id}>
                        <td data-label="Fecha" className="cell-nowrap">${H.formatDateTime(item.at)}</td>
                        <td data-label="Responsable">${item.actorName}</td>
                        <td data-label="Acción"><span className="strong">${capitalize(item.action)}</span></td>
                        <td data-label="Detalle" className="small">${item.detail}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>
              </div>
              ${audit.length > limit ? html`<div className="panel-foot">
                <span className="small muted">Se muestran ${limit} de ${audit.length} operaciones.</span>
                <button type="button" className="btn btn--secondary btn--sm" onClick=${function () { setLimit(limit + 100); }}>Mostrar más</button>
              </div>` : null}
            </div>`}
      </div>` : null}

      ${tab === 'retrasos' ? html`<div className="stack">
        <div className="panel">
          <div className="panel-head"><h2>Préstamos con retraso</h2></div>
          ${delays.length === 0
            ? html`<div className="panel-body"><p className="small muted">No hay retrasos registrados.</p></div>`
            : html`<${DataTable} columns=${delayColumns} rows=${delays} rowKey=${function (l) { return l.id; }} />`}
        </div>
        <div className="panel">
          <div className="panel-head"><h2>Advertencias emitidas</h2></div>
          <div className="panel-body">
            ${warnings.length === 0
              ? html`<p className="small muted">No se han emitido advertencias.</p>`
              : html`<div className="stack-sm">
                  ${warnings.map(function (item) {
                    return html`<div key=${item.warning.id} className=${'warning-item' + (item.warning.revokedAt ? ' is-revoked' : '')}>
                      <div className="warning-head">
                        <span className="warning-title">${item.user.name}: ${item.warning.reason}</span>
                        <span className="warning-date">${H.formatDateTime(item.warning.createdAt)}</span>
                      </div>
                      ${item.warning.message ? html`<div className="warning-msg">${item.warning.message}</div>` : null}
                      <div className="tiny muted mt-8">Registró: ${item.warning.by}${item.warning.revokedAt ? ' · Archivada' : ''}</div>
                    </div>`;
                  })}
                </div>`}
          </div>
        </div>
      </div>` : null}
    </div>`;
  }

  B.ui.AdminHistory = AdminHistory;
})(window);
