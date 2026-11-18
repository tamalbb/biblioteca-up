/* Panel administrativo: solicitudes, libros, usuarios, historial y ajustes. */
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
  const A = B.ui.admin = B.ui.admin || {};

  function findUser(db, id) {
    return db.users.find(function (u) { return u.id === id; }) || null;
  }

  function findBook(db, id) {
    return db.books.find(function (b) { return b.id === id; }) || null;
  }

  function findLoan(db, id) {
    return db.loans.find(function (l) { return l.id === id; }) || null;
  }

  function todayISO() {
    return H.todayISO();
  }

  function lateDays(loan) {
    if (loan.status !== 'entregado' && loan.status !== 'vencido') {
      return loan.lateDaysAtReturn || 0;
    }
    return Math.max(0, H.daysBetween(loan.dueDate, todayISO()));
  }

  function capitalize(text) {
    const value = String(text || '');
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  // Campo numérico opcional: vacío o sin registrar se guarda como «sin dato»,
  // nunca como cero.
  function optionalNumber(value) {
    return value === '' || value == null ? null : Number(value);
  }

  function exportCSV(name, headers, rows) {
    H.download(name + '-' + H.todayISO() + '.csv', H.toCSV(headers, rows), 'text/csv;charset=utf-8');
  }

  function loanRowsForExport(db, loans) {
    return loans.map(function (loan) {
      const book = findBook(db, loan.bookId) || {};
      const user = findUser(db, loan.userId) || {};
      return [
        loan.code, book.title || '', book.isbn || '', user.name || '', user.matricula || '', user.email || '',
        B.services.STATUS[loan.status] || loan.status, H.localDateOf(loan.requestedAt) || '', loan.pickupDate, loan.dueDate,
        H.localDateOf(loan.deliveredAt) || '', H.localDateOf(loan.returnedAt) || '', lateDays(loan), loan.warningCount || 0
      ];
    });
  }
  const LOAN_EXPORT_HEADERS = ['Folio', 'Libro', 'ISBN', 'Usuario', 'Matrícula', 'Correo', 'Estado', 'Solicitado',
    'Recogida', 'Devolución comprometida', 'Entregado', 'Devuelto', 'Días de retraso', 'Avisos'];

  function ActionForm(props) {
    const app = useApp();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      setError('');
      setBusy(true);
      try {
        await props.onSubmit();
        if (props.notice) app.notify(props.notice, 'success');
        props.onClose();
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    }

    return html`<${Modal} open=${true} onClose=${props.onClose} title=${props.title}
      subtitle=${props.subtitle} size=${props.size}>
      <form onSubmit=${submit} noValidate>
        ${error ? html`<div className="callout callout--danger mb-16" role="alert">
          <${Icon} name="alert" size=${18} /><div>${error}</div>
        </div>` : null}
        ${props.note || null}
        ${props.children}
        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick=${props.onClose}>Cancelar</button>
          <button type="submit" className=${'btn btn--' + (props.tone || 'primary')} disabled=${busy}>
            ${busy ? 'Guardando…' : props.submitLabel}
          </button>
        </div>
      </form>
    <//>`;
  }

  function ConfirmAction(props) {
    return html`<${ActionForm} title=${props.title} subtitle=${props.subtitle}
      onClose=${props.onClose} onSubmit=${props.onConfirm}
      submitLabel=${props.confirmLabel || 'Confirmar'} tone=${props.tone || 'primary'}
      notice=${props.notice} size=${props.size}>
      ${props.note || null}
      <p className="small">${props.message}</p>
      ${props.children || null}
    <//>`;
  }

  function ReasonAction(props) {
    const [reason, setReason] = useState('');
    return html`<${ActionForm} title=${props.title} subtitle=${props.subtitle}
      onClose=${props.onClose} submitLabel=${props.submitLabel || 'Enviar'}
      tone=${props.tone || 'danger'} notice=${props.notice}
      onSubmit=${function () { return props.onSubmit(reason); }}>
      ${props.note || null}
      <${Field} label=${props.label || 'Motivo'} htmlFor="action-reason" required
        hint=${props.hint || 'El usuario verá este texto en su cuenta.'}>
        <textarea id="action-reason" className="textarea" value=${reason} maxLength="500"
          onChange=${function (e) { setReason(e.target.value); }}
          placeholder=${props.placeholder || 'Escribe el motivo.'}></textarea>
      <//>
    <//>`;
  }

  Object.assign(A, {
    findUser: findUser,
    findBook: findBook,
    findLoan: findLoan,
    todayISO: todayISO,
    lateDays: lateDays,
    capitalize: capitalize,
    optionalNumber: optionalNumber,
    exportCSV: exportCSV,
    loanRowsForExport: loanRowsForExport,
    ActionForm: ActionForm,
    ConfirmAction: ConfirmAction,
    ReasonAction: ReasonAction,
    LOAN_EXPORT_HEADERS: LOAN_EXPORT_HEADERS
  });
})(window);
