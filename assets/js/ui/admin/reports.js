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
  const PERIODS = [['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['365', 'Último año'], ['0', 'Todo el historial']];

  function BarList(props) {
    const items = props.items || [];
    const max = Math.max.apply(null, items.map(function (item) { return item.count; }).concat([1]));
    if (!items.length) return html`<p className="small muted">${props.empty || 'Sin datos en este periodo.'}</p>`;
    return html`<div className="chart-bars">
      ${items.map(function (item) {
        return html`<div key=${item.id || item.label} className="chart-row">
          <span title=${item.label}>${item.label}</span>
          <div className="progress"><span style=${{ width: Math.round((item.count / max) * 100) + '%' }}></span></div>
          <span className="chart-value">${item.count}</span>
        </div>`;
      })}
    </div>`;
  }

  function AdminReports() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const [period, setPeriod] = usePersistentState('reportes.periodo', '90');
    const report = useMemo(function () { return B.services.reports(Number(period)); }, [db, period]);
    const stats = B.services.globalStats();
    const statusItems = Object.keys(B.services.STATUS)
      .filter(function (key) { return report.byStatus[key]; })
      .map(function (key) { return { id: key, label: B.services.STATUS[key], count: report.byStatus[key] }; });
    const sanctioned = db.users.filter(function (u) {
      return u.role !== 'admin' && (u.sanctions || []).length > 0;
    }).sort(function (a, b) { return (b.status === 'suspendido') - (a.status === 'suspendido') || a.name.localeCompare(b.name, 'es'); });

    return html`<div>
      <${PageHead} title="Reportes"
        description="Circulación del acervo, cumplimiento de devoluciones y usuarios sancionados."
        actions=${html`<button type="button" className="btn btn--secondary" disabled=${db.loans.length === 0}
          onClick=${function () {
            const cutoff = Number(period) ? H.addDays(H.todayISO(), -Number(period)) : null;
            const loans = db.loans.filter(function (l) {
              if (!cutoff) return true;
              return [l.requestedAt, l.deliveredAt, l.returnedAt, l.lostAt, l.rejectedAt, l.cancelledAt].some(function (value) {
                const date = H.localDateOf(value);
                return !!date && date >= cutoff;
              });
            });
            exportCSV('reporte-prestamos', LOAN_EXPORT_HEADERS, loanRowsForExport(db, loans));
            app.notify('Se descargó el reporte en CSV.', 'success');
          }}>
          <${Icon} name="download" size=${16} /> Exportar préstamos
        </button>`} />

      <div className="filters-bar">
        <select className="select" value=${period} aria-label="Periodo del reporte"
          onChange=${function (e) { setPeriod(e.target.value); }}>
          ${PERIODS.map(function (item) { return html`<option key=${item[0]} value=${item[0]}>${item[1]}</option>`; })}
        </select>
      </div>

      <div className="stat-grid">
        <${Stat} icon="clipboard" tone="neutral" value=${report.requested} label="Solicitudes recibidas" />
        <${Stat} icon="bookMarked" tone="blue" value=${report.delivered} label="Préstamos entregados" />
        <${Stat} icon="checkCircle" tone="green" value=${report.onTimeRate == null ? '—' : report.onTimeRate + '%'} label="Devoluciones a tiempo" />
        <${Stat} icon="clock" tone="amber" value=${report.late} label="Devoluciones con retraso" />
        <${Stat} icon="ban" tone="red" value=${stats.suspendedUsers} label="Cuentas suspendidas ahora" />
      </div>

      <div className="report-grid mt-24">
        <div className="panel">
          <div className="panel-head"><h2>Libros más prestados</h2></div>
          <div className="panel-body"><${BarList} items=${report.topBooks} /></div>
        </div>
        <div className="panel">
          <div className="panel-head"><h2>Préstamos por categoría</h2></div>
          <div className="panel-body"><${BarList} items=${report.byCategory} /></div>
        </div>
        <div className="panel">
          <div className="panel-head"><h2>Solicitudes por estado</h2></div>
          <div className="panel-body"><${BarList} items=${statusItems} /></div>
        </div>
        <div className="panel">
          <div className="panel-head"><h2>Usuarios con más préstamos</h2></div>
          <div className="panel-body"><${BarList} items=${report.topUsers} /></div>
        </div>
      </div>

      <div className="panel mt-24">
        <div className="panel-head">
          <h2>Usuarios sancionados</h2>
          <span className="small muted">${sanctioned.length} en total</span>
        </div>
        ${sanctioned.length === 0
          ? html`<div className="panel-body"><p className="small muted">Ninguna cuenta tiene sanciones registradas.</p></div>`
          : html`<div className="table-wrap">
              <table className="table">
                <thead><tr><th>Usuario</th><th>Motivo de la última sanción</th><th>Fecha</th><th>Estado</th><th>Resolución</th></tr></thead>
                <tbody>
                  ${sanctioned.map(function (user) {
                    const last = user.sanctions.slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); })[0];
                    return html`<tr key=${user.id}>
                      <td data-label="Usuario">
                        <div className="cell-title">${user.name}</div>
                        <div className="cell-muted tiny">${user.matricula || B.data.USER_TYPES[user.type].short}</div>
                      </td>
                      <td data-label="Motivo">${last.reason}${last.note ? html`<div className="cell-muted tiny">${last.note}</div>` : null}</td>
                      <td data-label="Fecha" className="cell-nowrap">${H.formatDate(H.localDateOf(last.at))}</td>
                      <td data-label="Estado"><${StatusBadge} kind="user" status=${user.status} /></td>
                      <td data-label="Resolución">${last.resolvedAt ? B.ui.resolutionText(last.resolution) : 'Pendiente'}</td>
                    </tr>`;
                  })}
                </tbody>
              </table>
            </div>`}
      </div>
    </div>`;
  }

  B.ui.AdminReports = AdminReports;
})(window);
