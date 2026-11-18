/* Vistas del usuario: préstamos, notificaciones y perfil. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const React = global.React;
  const html = B.ui.html;
  const { useState, useMemo, useRef } = React;
  const { Icon, Avatar, BookCover, PageHead, Modal, Field, Empty, Badge, StatusBadge, PasswordInput, useApp, useDb, usePersistentState } = B.ui;

  const CANCELLABLE = ['pendiente', 'aprobado', 'listo'];

  function findBook(db, id) {
    return db.books.find(function (b) { return b.id === id; }) || null;
  }

  function findUser(db, id) {
    return db.users.find(function (u) { return u.id === id; }) || null;
  }

  function daysLateOf(loan) {
    if (loan.status !== 'entregado' && loan.status !== 'vencido') return 0;
    return Math.max(0, H.daysBetween(loan.dueDate, H.todayISO()));
  }

  function LoanDetailModal(props) {
    const state = useDb();
    const db = state.db;
    const loan = props.loan;
    if (!loan) return null;
    const book = findBook(db, loan.bookId);
    const user = findUser(db, loan.userId);
    const late = daysLateOf(loan);
    const approvedBy = loan.approvedBy ? findUser(db, loan.approvedBy) : null;
    const deliveredBy = loan.deliveredBy ? findUser(db, loan.deliveredBy) : null;
    const returnedBy = loan.returnedBy ? findUser(db, loan.returnedBy) : null;

    const events = [
      { title: 'Solicitud registrada', at: loan.requestedAt, done: true },
      loan.approvedAt ? { title: 'Solicitud aprobada', at: loan.approvedAt, done: true, meta: approvedBy ? 'Autorizó ' + approvedBy.name : '' } : null,
      loan.status === 'listo' || loan.deliveredAt ? { title: 'Listo para recoger', at: H.fromISODate(loan.pickupDate).toISOString(), dateOnly: true, done: true } : null,
      loan.deliveredAt ? { title: 'Ejemplar entregado', at: loan.deliveredAt, done: true, meta: deliveredBy ? 'Registró ' + deliveredBy.name : '' } : null,
      loan.returnedAt ? { title: 'Ejemplar devuelto', at: loan.returnedAt, done: true, meta: returnedBy ? 'Registró ' + returnedBy.name : '' } : null,
      loan.rejectedAt ? { title: 'Solicitud rechazada', at: loan.rejectedAt, alert: true, meta: loan.rejectReason || '' } : null,
      loan.cancelledAt ? { title: loan.cancelledBy === 'system' ? 'Cancelada por el sistema' : 'Solicitud cancelada', at: loan.cancelledAt, alert: true, meta: loan.cancelReason || '' } : null,
      loan.lostAt ? { title: 'Reportado como no devuelto', at: loan.lostAt, alert: true, meta: loan.lostNotes || '' } : null,
      loan.settledAt ? { title: 'Multa cubierta', at: loan.settledAt, done: true, meta: loan.settledBy ? 'Registró ' + loan.settledBy : '' } : null
    ].filter(Boolean).sort(function (a, b) { return new Date(a.at) - new Date(b.at); });

    return html`<${Modal} open=${true} onClose=${props.onClose} size="wide"
      title=${book ? book.title : 'Préstamo'}
      subtitle=${'Folio ' + loan.code + ' · ' + (user ? user.name : 'Usuario')}>
      <div className="row row-top wrap" style=${{ gap: '16px', alignItems: 'flex-start' }}>
        <div style=${{ width: '110px', flex: '0 0 110px' }}>
          <${BookCover} book=${book || { title: 'Libro' }} small=${true} />
        </div>
        <div className="grow">
          <div className="row wrap" style=${{ gap: '6px' }}>
            <${StatusBadge} status=${loan.status} />
            ${late > 0 ? html`<${Badge} tone="red">${late} ${H.plural(late, 'día', 'días')} de retraso<//>` : null}
            ${(loan.warningCount || 0) > 0 && late > 0 ? html`<${Badge} tone="amber">Aviso ${loan.warningCount} de ${db.settings.warningLimit}<//>` : null}
            ${loan.settledAt ? html`<${Badge} tone="green">Multa cubierta<//>` : null}
          </div>
          <dl className="detail-grid mt-12">
            <div><div className="detail-label">Recogida</div><div className="detail-value">${H.formatDate(loan.pickupDate)}</div></div>
            <div><div className="detail-label">Devolución comprometida</div><div className="detail-value">${H.formatDate(loan.dueDate)}</div></div>
            <div><div className="detail-label">Tipo de usuario</div><div className="detail-value">${user ? B.data.USER_TYPES[user.type].short : '—'}</div></div>
            <div><div className="detail-label">Matrícula</div><div className="detail-value">${user && user.matricula ? user.matricula : 'No aplica'}</div></div>
          </dl>
        </div>
      </div>

      <h3 className="mt-24" style=${{ fontSize: '17px' }}>Historial del préstamo</h3>
      <div className="timeline mt-12">
        ${events.map(function (event, index) {
          return html`<div key=${index} className=${'timeline-item' + (event.alert ? ' is-alert' : event.done ? ' is-done' : '')}>
            <span className="timeline-dot"></span>
            <div>
              <div className="timeline-title">${event.title}</div>
              <div className="timeline-meta">${event.dateOnly ? H.formatDate(H.localDateOf(event.at)) : H.formatDateTime(event.at)}${event.meta ? '. ' + event.meta : ''}</div>
            </div>
          </div>`;
        })}
      </div>

      ${loan.wasLate && loan.returnedAt ? html`<div className="callout callout--warn mt-16">
        <${Icon} name="alert" size=${18} />
        <div>Este préstamo se devolvió con ${loan.lateDaysAtReturn} ${H.plural(loan.lateDaysAtReturn, 'día', 'días')} de retraso.</div>
      </div>` : null}

      ${props.footer ? html`<div className="modal-actions">${props.footer}</div>` : null}
    <//>`;
  }

  function CancelLoanModal(props) {
    const app = useApp();
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    if (!props.loan) return null;

    async function submit(event) {
      event.preventDefault();
      if (saving) return;
      setError('');
      if (reason.trim().length < 5) {
        setError('Escribe el motivo de la cancelación.');
        return;
      }
      setSaving(true);
      try {
        await B.services.cancelLoan(app.user.id, props.loan.id, reason);
        app.notify('Solicitud cancelada.', 'success');
        props.onClose();
      } catch (err) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
    }

    return html`<${Modal} open=${true} onClose=${props.onClose} title="Cancelar solicitud"
      subtitle=${'Folio ' + props.loan.code}>
      <form onSubmit=${submit} noValidate>
        ${error ? html`<div className="callout callout--danger mb-16">
          <${Icon} name="alert" size=${18} /><div>${error}</div>
        </div>` : null}
        <div className="callout callout--warn mb-16">
          <${Icon} name="info" size=${18} />
          <div>Al cancelar, el ejemplar vuelve a quedar disponible para otros usuarios. Esta acción no se puede deshacer.</div>
        </div>
        <${Field} label="Motivo" htmlFor="cancel-reason" required
          hint="La biblioteca verá este mensaje.">
          <textarea id="cancel-reason" className="textarea" value=${reason}
            onChange=${function (e) { setReason(e.target.value); }}
            placeholder="Por ejemplo: no podré acudir en la fecha de recogida."></textarea>
        <//>
        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick=${props.onClose}>Volver</button>
          <button type="submit" className="btn btn--danger" disabled=${saving}>
            ${saving ? 'Cancelando…' : 'Cancelar solicitud'}
          </button>
        </div>
      </form>
    <//>`;
  }

  function LoanCard(props) {
    const loan = props.loan;
    const book = props.book;
    const late = daysLateOf(loan);
    return html`<article className="loan-card">
      <${BookCover} book=${book || { title: 'Libro' }} small=${true} />
      <div className="loan-main">
        <div className="loan-title">${book ? book.title : 'Libro no disponible'}</div>
        <div className="loan-sub">${book ? book.author : ''} · Folio ${loan.code}</div>
        <div className="loan-dates">
          <div className="loan-date"><b>Recogida</b>${H.formatDate(loan.pickupDate)}</div>
          <div className="loan-date"><b>Devolución</b>${H.formatDate(loan.dueDate)}</div>
          ${loan.deliveredAt ? html`<div className="loan-date"><b>Entregado</b>${H.formatDate(H.localDateOf(loan.deliveredAt))}</div>` : null}
        </div>
      </div>
      <div className="loan-side">
        <${StatusBadge} status=${loan.status} />
        ${late > 0 ? html`<span className="loan-late">${late} ${H.plural(late, 'día', 'días')} de retraso</span>` : null}
        <div className="row" style=${{ gap: '4px' }}>
          <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { props.onDetail(loan); }}>Detalle</button>
          ${CANCELLABLE.includes(loan.status) ? html`<button type="button" className="btn btn--danger-quiet btn--sm"
            onClick=${function () { props.onCancel(loan); }}>Cancelar</button>` : null}
        </div>
      </div>
    </article>`;
  }

  function LoansView() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const user = app.user;
    const [tab, setTab] = usePersistentState('prestamos.tab', 'activos');
    const [detail, setDetail] = useState(null);
    const [cancelLoan, setCancelLoan] = useState(null);

    const summary = useMemo(function () { return B.services.userSummary(user.id); }, [db, user]);
    const current = summary.current;
    const history = summary.history;
    const list = tab === 'activos' ? current : history;
    const overdue = current.filter(function (l) { return l.status === 'vencido'; });
    const limit = summary.limit;

    return html`<div>
      <${PageHead} title="Mis préstamos"
        description="Consulta las fechas comprometidas, el estado de cada solicitud y tu historial."
        actions=${html`<button type="button" className="btn btn--primary" onClick=${function () { app.navigate('catalogo'); }}>
          <${Icon} name="bookOpen" size=${16} /> Explorar catálogo
        </button>`} />

      ${user.status === 'suspendido' ? html`<div className="callout callout--danger mb-16">
        <${Icon} name="ban" size=${20} />
        <div>
          <strong>Tu cuenta está suspendida</strong>
          ${user.suspension ? 'Motivo: ' + user.suspension.reason + '. ' + (user.suspension.note || '') : 'Acude a la biblioteca para revisar tu caso.'}
        </div>
      </div>` : null}

      ${user.status === 'pendiente' ? html`<div className="callout callout--warn mb-16">
        <${Icon} name="clock" size=${20} />
        <div><strong>Cuenta pendiente de validación</strong>La biblioteca debe verificar tu matrícula antes de que puedas solicitar préstamos.</div>
      </div>` : null}

      ${overdue.length ? html`<div className="callout callout--danger mb-16">
        <${Icon} name="alert" size=${20} />
        <div>
          <strong>Tienes ${overdue.length} ${H.plural(overdue.length, 'préstamo vencido', 'préstamos vencidos')}</strong>
          Devuelve el material cuanto antes para evitar más advertencias. Revisa la fecha límite en cada tarjeta.
        </div>
      </div>` : null}

      <div className="panel panel--flat mb-16">
        <div className="panel-body" style=${{ padding: '14px 18px' }}>
          <div className="row between wrap">
            <div className="grow" style=${{ minWidth: '180px' }}>
              <div className="detail-label">Límite de préstamo</div>
              <div className="row" style=${{ gap: '8px' }}>
                <strong>${limit.used} de ${limit.limit}</strong>
                <span className="small muted">libros en uso</span>
              </div>
              <div className="progress mt-8"><span style=${{ width: Math.min(100, (limit.used / Math.max(1, limit.limit)) * 100) + '%' }}></span></div>
            </div>
            <div className="text-right">
              <div className="detail-label">Devoluciones a tiempo</div>
              <div className="strong">${summary.onTime} ${H.plural(summary.onTime, 'devolución', 'devoluciones')}</div>
            </div>
            <div className="text-right">
              <div className="detail-label">Advertencias vigentes</div>
              <div className="strong">${summary.warnings.length} de ${db.settings.warningLimit}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected=${tab === 'activos'}
          className=${'tab' + (tab === 'activos' ? ' is-active' : '')}
          onClick=${function () { setTab('activos'); }}>
          Activos <span className="tab-count">${current.length}</span>
        </button>
        <button type="button" role="tab" aria-selected=${tab === 'historial'}
          className=${'tab' + (tab === 'historial' ? ' is-active' : '')}
          onClick=${function () { setTab('historial'); }}>
          Historial <span className="tab-count">${history.length}</span>
        </button>
      </div>

      ${list.length === 0
        ? html`<${Empty} icon="bookMarked"
            title=${tab === 'activos' ? 'No tienes préstamos activos' : 'Tu historial está vacío'}
            message=${tab === 'activos'
              ? 'Explora el catálogo y solicita un libro. Puedes elegir la fecha de recogida y de devolución.'
              : 'Aquí aparecerán los préstamos que hayas completado.'}
            action=${tab === 'activos'
              ? html`<button type="button" className="btn btn--primary" onClick=${function () { app.navigate('catalogo'); }}>Ver catálogo</button>`
              : null} />`
        : html`<div className="loan-list">
            ${list.map(function (loan) {
              return html`<${LoanCard} key=${loan.id} loan=${loan} book=${findBook(db, loan.bookId)}
                onDetail=${setDetail} onCancel=${setCancelLoan} />`;
            })}
          </div>`}

      <${LoanDetailModal} loan=${detail} onClose=${function () { setDetail(null); }}
        footer=${detail && CANCELLABLE.includes(detail.status)
          ? html`<button type="button" className="btn btn--secondary" onClick=${function () { setDetail(null); }}>Cerrar</button>
              <button type="button" className="btn btn--danger" onClick=${function () { setCancelLoan(detail); setDetail(null); }}>Cancelar solicitud</button>`
          : html`<button type="button" className="btn btn--secondary" onClick=${function () { setDetail(null); }}>Cerrar</button>`} />
      <${CancelLoanModal} loan=${cancelLoan} onClose=${function () { setCancelLoan(null); }} />
    </div>`;
  }

  const NOTIFICATION_ICONS = {
    solicitud: 'clipboard', aprobacion: 'checkCircle', rechazo: 'xCircle',
    cancelacion: 'xCircle', listo: 'bell', entrega: 'bookOpen',
    devolucion: 'undo', recordatorio: 'clock', vencido: 'alert',
    advertencia: 'alert', suspension: 'ban', reactivacion: 'unlock',
    cuenta: 'user', sistema: 'info'
  };

  function NotificationsView() {
    const app = useApp();
    const state = useDb();
    const user = app.user;
    const [filter, setFilter] = useState('todas');
    const notifications = useMemo(function () {
      return B.services.notificationsFor(user.id);
    }, [state, user]);
    const unread = notifications.filter(function (n) { return !n.read; }).length;
    const list = filter === 'unread' ? notifications.filter(function (n) { return !n.read; }) : notifications;

    // Abrir un aviso lo marca como leído y lleva a la sección relacionada.
    function open(item) {
      if (!item.read) B.services.markNotificationRead(user.id, item.id);
      if (item.loanId) app.navigate(user.role === 'admin' ? 'admin-solicitudes' : 'prestamos');
      else if (user.role === 'admin' && item.kind === 'solicitud') app.navigate('admin-usuarios');
    }

    return html`<div>
      <${PageHead} title="Notificaciones"
        description="Aquí se reúnen las respuestas a tus solicitudes, recordatorios y avisos de tu cuenta."
        actions=${unread ? html`<button type="button" className="btn btn--secondary"
          onClick=${function () {
            B.services.markAllNotificationsRead(user.id).then(
              function () { app.notify('Avisos marcados como leídos.', 'success'); },
              function (err) { app.notify(err.message, 'error'); }
            );
          }}>
          Marcar todos como leídos
        </button>` : null} />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected=${filter === 'todas'}
          className=${'tab' + (filter === 'todas' ? ' is-active' : '')} onClick=${function () { setFilter('todas'); }}>
          Todas <span className="tab-count">${notifications.length}</span>
        </button>
        <button type="button" role="tab" aria-selected=${filter === 'unread'}
          className=${'tab' + (filter === 'unread' ? ' is-active' : '')} onClick=${function () { setFilter('unread'); }}>
          Sin leer <span className="tab-count">${unread}</span>
        </button>
      </div>

      ${list.length === 0
        ? html`<${Empty} icon="bell" title=${filter === 'unread' ? 'No tienes avisos sin leer' : 'Todavía no hay avisos'}
            message="Cuando tu solicitud cambie de estado o se acerque una fecha de devolución, aparecerá aquí." />`
        : html`<div className="notif-list">
            ${list.map(function (item) {
              return html`<button key=${item.id} type="button"
                className=${'notif-item' + (item.read ? '' : ' is-unread')}
                onClick=${function () { open(item); }}>
                <span className="notif-icon"><${Icon} name=${NOTIFICATION_ICONS[item.kind] || 'info'} size=${17} /></span>
                <span className="grow">
                  <span className="notif-title">${item.title}</span>
                  <span className="notif-msg" style=${{ display: 'block' }}>${item.message}</span>
                  <span className="notif-time" style=${{ display: 'block' }} title=${H.formatDateTime(item.createdAt)}>${H.relativeTime(item.createdAt)}</span>
                </span>
                ${item.read ? null : html`<span className="notif-unread-dot" title="Sin leer"></span>`}
              </button>`;
            })}
          </div>`}
    </div>`;
  }

  function PhotoSection() {
    const app = useApp();
    const state = useDb();
    const user = app.user;
    const fileRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const size = (B.config && B.config.photoSize) || 500;
    const maxMB = (B.config && B.config.maxPhotoMB) || 5;

    function pick() {
      if (fileRef.current) fileRef.current.click();
    }

    async function onChange(event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      setError('');
      setInfo('');
      setBusy(true);
      try {
        const dataUrl = await H.processSquareImage(file, { size: size, quality: 0.86, maxMB: maxMB });
        await B.services.setProfilePhoto(user.id, dataUrl, { width: size, height: size });
        setInfo('Fotografía actualizada.');
        app.notify('Fotografía actualizada.', 'success');
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    }

    async function removePhoto() {
      setError('');
      setInfo('');
      setBusy(true);
      try {
        await B.services.removeProfilePhoto(user.id);
        app.notify('Fotografía eliminada.', 'success');
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    }

    return html`<div className="panel profile-card">
      <${Avatar} user=${user} size="lg" />
      <div className="profile-name">${user.name}</div>
      <div className="profile-role">${user.role === 'admin' ? 'Personal de biblioteca' : B.data.USER_TYPES[user.type].short + (user.matricula ? ', matrícula ' + user.matricula : '')}</div>
      <div className="profile-photo-actions">
        <button type="button" className="btn btn--secondary btn--sm" onClick=${pick} disabled=${busy}>
          <${Icon} name="camera" size=${15} /> ${busy ? 'Procesando…' : user.photo ? 'Cambiar fotografía' : 'Subir fotografía'}
        </button>
        ${user.photo ? html`<button type="button" className="btn btn--ghost btn--sm" disabled=${busy}
          onClick=${removePhoto}>
          Quitar fotografía
        </button>` : null}
        <input ref=${fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hide"
          onChange=${onChange} aria-label="Seleccionar fotografía de perfil" />
        <div className="photo-help">JPG, PNG o WebP de hasta ${maxMB} MB. Se recorta al centro en formato cuadrado.</div>
        ${error ? html`<div className="field-error mt-8">${error}</div>` : null}
        ${info ? html`<div className="field-hint mt-8">${info}</div>` : null}
      </div>

      <dl className="kv-list">
        <div className="kv"><dt>Estado</dt><dd><${StatusBadge} kind="user" status=${user.status} /></dd></div>
        <div className="kv"><dt>Tipo de cuenta</dt><dd>${user.role === 'admin' ? 'Administración' : B.data.USER_TYPES[user.type].short}</dd></div>
        ${user.role === 'admin' ? null : html`<div className="kv"><dt>Matrícula</dt><dd>${user.matricula || 'No aplica'}</dd></div>`}
        ${user.institution ? html`<div className="kv"><dt>Institución</dt><dd>${user.institution}</dd></div>` : null}
        <div className="kv"><dt>Alta</dt><dd>${H.formatDate(H.localDateOf(user.createdAt))}</dd></div>
      </dl>
      ${user.suspension ? html`<div className="callout callout--danger mt-16" style=${{ textAlign: 'left' }}>
        <${Icon} name="ban" size=${18} />
        <div><strong>Cuenta suspendida</strong>${user.suspension.reason}. ${user.suspension.note || ''}</div>
      </div>` : null}
    </div>`;
  }

  function PasswordSection() {
    const app = useApp();
    const user = app.user;
    const [form, setForm] = useState({ current: '', next: '', confirm: '' });
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    function update(key, value) {
      setForm(function (current) { return Object.assign({}, current, { [key]: value }); });
    }

    async function submit(event) {
      event.preventDefault();
      if (saving) return;
      setError('');
      if (form.next !== form.confirm) {
        setError('La contraseña nueva y su confirmación no coinciden.');
        return;
      }
      setSaving(true);
      try {
        await B.services.changePassword(user.id, form.current, form.next);
        setForm({ current: '', next: '', confirm: '' });
        app.notify('Contraseña actualizada.', 'success');
      } catch (err) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
    }

    return html`<div className="panel" id="cambiar-contrasena">
      <div className="panel-head"><h2>Contraseña</h2></div>
      <div className="panel-body">
        <form onSubmit=${submit} noValidate className="form-section">
          ${user.mustChangePassword ? html`<div className="callout callout--warn">
            <${Icon} name="key" size=${18} />
            <div><strong>Tu contraseña es temporal</strong>La asignó la biblioteca. Cámbiala por una que solo tú conozcas.</div>
          </div>` : null}
          ${error ? html`<div className="callout callout--danger" role="alert">
            <${Icon} name="alert" size=${18} /><div>${error}</div>
          </div>` : null}
          <div className="form-grid">
            <div className="span-2">
              <${Field} label="Contraseña actual" htmlFor="pw-current" required>
                <${PasswordInput} id="pw-current" value=${form.current}
                  onChange=${function (value) { update('current', value); }} />
              <//>
            </div>
            <${Field} label="Contraseña nueva" htmlFor="pw-next" required hint="Mínimo 8 caracteres, con letras y números.">
              <${PasswordInput} id="pw-next" autoComplete="new-password" value=${form.next}
                onChange=${function (value) { update('next', value); }} />
            <//>
            <${Field} label="Confirmar contraseña nueva" htmlFor="pw-confirm" required>
              <${PasswordInput} id="pw-confirm" autoComplete="new-password" value=${form.confirm}
                onChange=${function (value) { update('confirm', value); }} />
            <//>
          </div>
          <div className="row" style=${{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn--primary" disabled=${saving || !form.current || !form.next}>
              ${saving ? 'Guardando…' : 'Cambiar contraseña'}
            </button>
          </div>
        </form>
      </div>
    </div>`;
  }

  function ProfileView() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const user = app.user;
    const summary = useMemo(function () { return B.services.userSummary(user.id); }, [state, user]);
    const [form, setForm] = useState(function () {
      return {
        name: user.name, email: user.email, phone: user.phone || '',
        career: user.career || '', institution: user.institution || '',
        address: user.address || '', idType: user.idType || 'INE', idNumber: user.idNumber || ''
      };
    });
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const [saving, setSaving] = useState(false);

    function update(key, value) {
      setForm(function (current) {
        const next = Object.assign({}, current);
        next[key] = value;
        return next;
      });
      setSaved(false);
    }

    async function submit(event) {
      event.preventDefault();
      if (saving) return;
      setError('');
      setSaving(true);
      try {
        await B.services.updateProfile(user.id, form);
        setSaved(true);
        app.notify('Datos actualizados.', 'success');
      } catch (err) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
    }

    const limit = summary.limit;
    const percent = Math.min(100, Math.round((limit.used / Math.max(1, limit.limit)) * 100));
    const isStaff = user.role === 'admin';

    return html`<div>
      <${PageHead} title="Mi perfil"
        description="Actualiza tus datos, tu fotografía y revisa el estado de tu cuenta." />

      <div className="profile-grid">
        <${PhotoSection} />

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><h2>Información personal</h2></div>
            <div className="panel-body">
              <form onSubmit=${submit} noValidate className="form-section">
                ${error ? html`<div className="callout callout--danger">
                  <${Icon} name="alert" size=${18} /><div>${error}</div>
                </div>` : null}
                ${saved ? html`<div className="callout callout--success">
                  <${Icon} name="checkCircle" size=${18} /><div>Los cambios se guardaron correctamente.</div>
                </div>` : null}
                <div className="form-grid">
                  <div className="span-2">
                    <${Field} label="Nombre completo" htmlFor="pf-name" required>
                      <input id="pf-name" className="input" value=${form.name}
                        onChange=${function (e) { update('name', e.target.value); }} />
                    <//>
                  </div>
                  <${Field} label="Correo electrónico" htmlFor="pf-email" required>
                    <input id="pf-email" className="input" type="email" value=${form.email}
                      onChange=${function (e) { update('email', e.target.value); }} />
                  <//>
                  <${Field} label="Teléfono" htmlFor="pf-phone">
                    <input id="pf-phone" className="input" type="tel" value=${form.phone}
                      onChange=${function (e) { update('phone', e.target.value); }} />
                  <//>
                  ${user.type !== 'visitante' && !isStaff ? html`
                    <${Field} label="Programa educativo" htmlFor="pf-career" required>
                      <input id="pf-career" className="input" value=${form.career}
                        onChange=${function (e) { update('career', e.target.value); }} />
                    <//>
                  ` : null}
                  ${user.type === 'externa' ? html`
                    <${Field} label="Institución" htmlFor="pf-institution" required>
                      <input id="pf-institution" className="input" value=${form.institution}
                        onChange=${function (e) { update('institution', e.target.value); }} />
                    <//>
                  ` : null}
                  ${user.type === 'visitante' ? html`
                    <${Field} label="Tipo de identificación" htmlFor="pf-idtype" required>
                      <select id="pf-idtype" className="select" value=${form.idType}
                        onChange=${function (e) { update('idType', e.target.value); }}>
                        ${B.data.ID_TYPES.map(function (item) { return html`<option key=${item} value=${item}>${item}</option>`; })}
                      </select>
                    <//>
                    <${Field} label="Número de identificación" htmlFor="pf-idnumber" required>
                      <input id="pf-idnumber" className="input" value=${form.idNumber}
                        onChange=${function (e) { update('idNumber', e.target.value.toUpperCase()); }} />
                    <//>
                    <div className="span-2">
                      <${Field} label="Dirección" htmlFor="pf-address">
                        <input id="pf-address" className="input" value=${form.address}
                          onChange=${function (e) { update('address', e.target.value); }} />
                      <//>
                    </div>
                  ` : null}
                </div>
                <div className="row between wrap">
                  <p className="tiny muted">${isStaff ? '' : 'La matrícula y el tipo de cuenta solo pueden modificarse en la biblioteca.'}</p>
                  <button type="submit" className="btn btn--primary" disabled=${saving}>
                    ${saving ? 'Guardando…' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            </div>
          </div>

          <${PasswordSection} />

          ${isStaff ? null : html`<div className="panel">
            <div className="panel-head"><h2>Resumen de cuenta</h2></div>
            <div className="panel-body">
              <div className="row between wrap mb-8">
                <span className="small muted">Límite de préstamo</span>
                <span className="strong">${limit.used} de ${limit.limit} libros</span>
              </div>
              <div className="progress"><span style=${{ width: percent + '%' }}></span></div>
              <div className="detail-grid mt-16">
                <div><div className="detail-label">Préstamos activos</div><div className="detail-value">${summary.current.length}</div></div>
                <div><div className="detail-label">Devoluciones a tiempo</div><div className="detail-value">${summary.onTime}</div></div>
                <div><div className="detail-label">Advertencias vigentes</div><div className="detail-value">${summary.warnings.length} de ${db.settings.warningLimit}</div></div>
                <div><div className="detail-label">Cumplimiento</div><div className="detail-value">${summary.compliance == null ? 'Sin historial' : summary.compliance + '%'}</div></div>
              </div>
              ${limit.penalty > 0 ? html`<div className="callout callout--warn mt-16">
                <${Icon} name="info" size=${18} />
                <div>Tu límite se redujo temporalmente por retrasos o advertencias vigentes. Regulariza tus préstamos para recuperarlo.</div>
              </div>` : null}
            </div>
          </div>`}
        </div>
      </div>

      ${isStaff ? null : html`<div>
      <div className="dash-grid mt-24">
        <div className="panel">
          <div className="panel-head">
            <h2>Préstamos actuales</h2>
            <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { app.navigate('prestamos'); }}>Ver todos</button>
          </div>
          <div className="panel-body">
            ${summary.current.length === 0
              ? html`<p className="small muted">No tienes préstamos activos.</p>`
              : html`<div className="loan-list">
                  ${summary.current.slice(0, 3).map(function (loan) {
                    const book = db.books.find(function (b) { return b.id === loan.bookId; });
                    return html`<div key=${loan.id} className="row between wrap" style=${{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                      <div className="grow" style=${{ minWidth: '150px' }}>
                        <div className="strong small">${book ? book.title : 'Libro'}</div>
                        <div className="tiny muted">Devolución: ${H.formatDate(loan.dueDate)}</div>
                      </div>
                      <${StatusBadge} status=${loan.status} />
                    </div>`;
                  })}
                </div>`}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><h2>Advertencias</h2></div>
          <div className="panel-body">
            ${summary.allWarnings.length === 0
              ? html`<p className="small muted">No tienes advertencias registradas.</p>`
              : html`<div className="stack-sm">
                  ${summary.allWarnings.slice(0, 4).map(function (warning) {
                    return html`<div key=${warning.id} className=${'warning-item' + (warning.revokedAt ? ' is-revoked' : '')}>
                      <div className="warning-head">
                        <span className="warning-title">${warning.reason}</span>
                        <span className="warning-date">${H.formatDate(H.localDateOf(warning.createdAt))}</span>
                      </div>
                      ${warning.message ? html`<div className="warning-msg">${warning.message}</div>` : null}
                      ${warning.revokedAt ? html`<div className="tiny muted mt-8">Archivada por reactivación de cuenta.</div>` : null}
                    </div>`;
                  })}
                </div>`}
          </div>
        </div>
      </div>

      <div className="panel mt-24">
        <div className="panel-head"><h2>Sanciones e historial de cumplimiento</h2></div>
        <div className="panel-body">
          ${summary.sanctions.length === 0
            ? html`<p className="small muted">No se han registrado sanciones en tu cuenta.</p>`
            : html`<div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Motivo</th><th>Fecha</th><th>Estado</th><th>Resolución</th></tr></thead>
                  <tbody>
                    ${summary.sanctions.map(function (sanction) {
                      return html`<tr key=${sanction.id}>
                        <td data-label="Motivo">${sanction.reason}${sanction.note ? html`<div className="cell-muted tiny">${sanction.note}</div>` : null}</td>
                        <td data-label="Fecha">${H.formatDateTime(sanction.at)}</td>
                        <td data-label="Estado">${sanction.resolvedAt ? html`<${Badge} tone="green">Resuelta<//>` : html`<${Badge} tone="red">Activa<//>`}</td>
                        <td data-label="Resolución">${sanction.resolution ? resolutionText(sanction.resolution) + (sanction.resolvedBy ? ', ' + sanction.resolvedBy : '') : 'Pendiente'}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>
              </div>`}
        </div>
      </div>
      </div>`}
    </div>`;
  }

  function resolutionText(resolution) {
    if (resolution === 'multa_pagada') return 'Multa pagada';
    if (resolution === 'devolucion') return 'Devolución del ejemplar';
    if (resolution === 'decision') return 'Decisión administrativa';
    return resolution;
  }

  B.ui.LoansView = LoansView;
  B.ui.NotificationsView = NotificationsView;
  B.ui.ProfileView = ProfileView;
  B.ui.LoanDetailModal = LoanDetailModal;
  B.ui.resolutionText = resolutionText;
})(window);
