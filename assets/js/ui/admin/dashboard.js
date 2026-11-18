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
  function AdminDashboard() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const stats = B.services.globalStats();
    const pending = db.loans.filter(function (l) { return l.status === 'pendiente'; })
      .sort(function (a, b) { return new Date(a.requestedAt) - new Date(b.requestedAt); });
    const overdue = db.loans.filter(function (l) { return l.status === 'vencido'; });
    const recentAudit = db.audit.slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); }).slice(0, 6);
    const facets = B.services.catalogFacets();
    const maxCategory = Math.max.apply(null, facets.categories.map(function (c) { return c.count; }).concat([1]));

    // Abre la lista de solicitudes con el estado ya filtrado.
    function openRequests(status) {
      B.ui.setViewMemory('solicitudes.status', status);
      app.navigate('admin-solicitudes');
    }

    const columns = [
      {
        key: 'book', label: 'Solicitud',
        render: function (loan) {
          const book = findBook(db, loan.bookId);
          return html`<div>
            <div className="cell-title">${book ? book.title : 'Libro'}</div>
            <div className="cell-muted tiny">${loan.code}</div>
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
              <div className="user-cell-sub">${user ? B.data.USER_TYPES[user.type].short : ''}</div>
            </div>
          </div>`;
        }
      },
      { key: 'pickup', label: 'Recogida', className: 'cell-nowrap', render: function (l) { return H.formatDate(l.pickupDate); } },
      { key: 'due', label: 'Devolución', className: 'cell-nowrap', render: function (l) { return H.formatDate(l.dueDate); } },
      {
        key: 'actions', label: 'Acciones', className: 'cell-actions',
        render: function (loan) {
          return html`<button type="button" className="btn btn--primary btn--sm"
            onClick=${function () { openRequests('pendiente'); }}>
            Revisar
          </button>`;
        }
      }
    ];

    return html`<div>
      <${PageHead} title="Panel general"
        description=${'Hoy: ' + stats.deliveredToday + ' ' + H.plural(stats.deliveredToday, 'entrega', 'entregas') + ' y ' +
          stats.returnedToday + ' ' + H.plural(stats.returnedToday, 'devolución', 'devoluciones') + '. ' +
          stats.available + ' de ' + stats.copies + ' ejemplares disponibles.'} />

      <div className="stat-grid">
        <${Stat} icon="clipboard" tone="amber" value=${stats.pendingLoans} label="Solicitudes por revisar"
          onClick=${function () { openRequests('pendiente'); }} />
        <${Stat} icon="checkCircle" tone="green" value=${stats.readyLoans} label="Apartados por entregar"
          onClick=${function () { openRequests('listo'); }} />
        <${Stat} icon="bookMarked" tone="blue" value=${stats.activeLoans} label="Libros prestados"
          onClick=${function () { openRequests('entregado'); }} />
        <${Stat} icon="alert" tone="red" value=${stats.overdue} label="Préstamos vencidos"
          onClick=${function () { openRequests('vencido'); }} />
        <${Stat} icon="users" tone="neutral" value=${stats.pendingUsers} label="Cuentas por validar"
          onClick=${function () { app.navigate('admin-usuarios'); }} />
      </div>

      <div className="dash-grid mt-24">
        <div className="stack">
          <div className="panel">
            <div className="panel-head">
              <h2>Solicitudes pendientes</h2>
              <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { openRequests('pendiente'); }}>Ver todas</button>
            </div>
            ${pending.length === 0
              ? html`<div className="panel-body"><p className="small muted">No hay solicitudes pendientes de revisión.</p></div>`
              : html`<${DataTable} columns=${columns} rows=${pending.slice(0, 5)} rowKey=${function (l) { return l.id; }} />`}
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Préstamos vencidos</h2>
              <span className="badge badge--red">${overdue.length}</span>
            </div>
            <div className="panel-body">
              ${overdue.length === 0
                ? html`<p className="small muted">No hay préstamos vencidos. Todas las devoluciones están al día.</p>`
                : html`<div className="stack-sm">
                    ${overdue.slice(0, 5).map(function (loan) {
                      const user = findUser(db, loan.userId);
                      const book = findBook(db, loan.bookId);
                      const late = lateDays(loan);
                      return html`<div key=${loan.id} className="row between wrap" style=${{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                        <div className="grow" style=${{ minWidth: '160px' }}>
                          <div className="strong small">${book ? book.title : 'Libro'}</div>
                          <div className="tiny muted">${user ? user.name : '—'}, folio ${loan.code}</div>
                        </div>
                        <span className="loan-late">${late} ${H.plural(late, 'día', 'días')}</span>
                      </div>`;
                    })}
                  </div>`}
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><h2>Acciones rápidas</h2></div>
            <div className="panel-body quick-actions">
              <button type="button" className="quick-action" onClick=${function () { app.navigate('admin-libros'); }}>
                <${Icon} name="plus" size=${17} /> Agregar o editar libros
              </button>
              <button type="button" className="quick-action" onClick=${function () { app.navigate('admin-reportes'); }}>
                <${Icon} name="chart" size=${17} /> Ver reportes
              </button>
              <button type="button" className="quick-action" onClick=${function () { app.navigate('admin-historial'); }}>
                <${Icon} name="history" size=${17} /> Historial de operaciones
              </button>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><h2>Actividad reciente</h2></div>
            <div className="panel-body" style=${{ paddingTop: '6px', paddingBottom: '6px' }}>
              ${recentAudit.length === 0
                ? html`<p className="small muted">Aún no hay movimientos.</p>`
                : recentAudit.map(function (item) {
                    return html`<div key=${item.id} className="activity-item">
                      <span className="activity-dot"></span>
                      <div>
                        <div>${capitalize(item.action)}</div>
                        <div className="activity-meta">${item.actorName}, ${H.relativeTime(item.at).toLowerCase()}</div>
                      </div>
                    </div>`;
                  })}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><h2>Títulos por categoría</h2></div>
            <div className="panel-body chart-bars">
              ${facets.categories.map(function (item) {
                return html`<div key=${item.value} className="chart-row">
                  <span>${item.value}</span>
                  <div className="progress"><span style=${{ width: Math.round((item.count / maxCategory) * 100) + '%' }}></span></div>
                  <span className="chart-value">${item.count}</span>
                </div>`;
              })}
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  B.ui.AdminDashboard = AdminDashboard;
})(window);
