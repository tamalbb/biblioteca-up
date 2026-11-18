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
  function UserDetailModal(props) {
    const state = useDb();
    const db = state.db;
    const user = findUser(db, props.userId);
    const [tab, setTab] = useState('resumen');
    if (!user) return null;
    const summary = B.services.userSummary(user.id);
    const limit = summary.limit;

    const currentColumns = [
      { key: 'book', label: 'Libro', render: function (loan) { return findBook(db, loan.bookId) ? findBook(db, loan.bookId).title : '—'; } },
      { key: 'due', label: 'Devolución', render: function (loan) { return H.formatDate(loan.dueDate); } },
      { key: 'status', label: 'Estado', render: function (loan) { return html`<${StatusBadge} status=${loan.status} />`; } },
      { key: 'late', label: 'Retraso', render: function (loan) { const l = lateDays(loan); return l > 0 ? l + ' días' : '—'; } }
    ];

    return html`<${Modal} open=${true} onClose=${props.onClose} size="xl"
      title=${user.name} subtitle=${B.data.USER_TYPES[user.type].label + ' · ' + (user.matricula || 'Sin matrícula')}>
      <div className="row row-top wrap mb-16">
        <${Avatar} user=${user} size="lg" />
        <div className="grow">
          <div className="row wrap" style=${{ gap: '6px' }}>
            <${StatusBadge} kind="user" status=${user.status} />
            ${summary.outstanding ? html`<${Badge} tone="red">Ejemplar pendiente<//>` : null}
            ${limit.penalty > 0 ? html`<${Badge} tone="amber">Límite reducido<//>` : null}
          </div>
          <div className="detail-grid mt-12">
            <div><div className="detail-label">Correo</div><div className="detail-value">${user.email}${user.emailVerified === false ? ' (sin confirmar)' : ''}</div></div>
            <div><div className="detail-label">Teléfono</div><div className="detail-value">${user.phone || 'No registrado'}</div></div>
            <div><div className="detail-label">Carrera</div><div className="detail-value">${user.career || 'No registrada'}</div></div>
            <div><div className="detail-label">Institución</div><div className="detail-value">${user.institution || 'Institución propia'}</div></div>
            ${user.type === 'visitante' ? html`<div><div className="detail-label">Identificación</div><div className="detail-value">${user.idType} ${user.idNumber}</div></div>` : null}
            <div><div className="detail-label">Alta</div><div className="detail-value">${H.formatDate(H.localDateOf(user.createdAt))}</div></div>
            <div><div className="detail-label">Último acceso</div><div className="detail-value">${user.lastLoginAt ? H.formatDateTime(user.lastLoginAt) : 'Sin registro'}</div></div>
          </div>
        </div>
      </div>

      <div className="tabs" role="tablist">
        ${[['resumen', 'Resumen'], ['prestamos', 'Préstamos'], ['advertencias', 'Advertencias'], ['sanciones', 'Sanciones']].map(function (item) {
          return html`<button key=${item[0]} type="button" role="tab" aria-selected=${tab === item[0]}
            className=${'tab' + (tab === item[0] ? ' is-active' : '')}
            onClick=${function () { setTab(item[0]); }}>${item[1]}</button>`;
        })}
      </div>

      ${tab === 'resumen' ? html`<div>
        <div className="detail-grid">
          <div><div className="detail-label">Préstamos realizados</div><div className="detail-value">${summary.loans.length}</div></div>
          <div><div className="detail-label">Préstamos activos</div><div className="detail-value">${summary.current.length}</div></div>
          <div><div className="detail-label">Libros pendientes de devolución</div><div className="detail-value">${summary.current.filter(function (l) { return ['entregado', 'vencido', 'listo', 'aprobado'].includes(l.status); }).length}</div></div>
          <div><div className="detail-label">Advertencias vigentes</div><div className="detail-value">${summary.warnings.length} de ${db.settings.warningLimit}</div></div>
          <div><div className="detail-label">Reportes acumulados</div><div className="detail-value">${summary.allWarnings.length}</div></div>
          <div><div className="detail-label">Cumplimiento</div><div className="detail-value">${summary.compliance == null ? 'Sin historial' : summary.compliance + '%'}</div></div>
          <div><div className="detail-label">Límite actual</div><div className="detail-value">${limit.used} de ${limit.limit} libros</div></div>
          <div><div className="detail-label">Devoluciones a tiempo</div><div className="detail-value">${summary.onTime}</div></div>
        </div>
        ${user.status === 'pendiente' ? html`<div className="callout callout--warn mt-16">
          <${Icon} name="clock" size=${18} />
          <div>La matrícula de esta cuenta está pendiente de validación. Revisa que los datos coincidan con la credencial antes de aprobarla.</div>
        </div>` : null}
        ${user.status === 'suspendido' && user.suspension ? html`<div className="callout callout--danger mt-16">
          <${Icon} name="ban" size=${18} />
          <div><strong>Suspensión activa</strong>${user.suspension.reason}. ${user.suspension.note || ''} · ${H.formatDateTime(user.suspension.at)}</div>
        </div>` : null}
        ${user.rejectionReason ? html`<div className="callout callout--danger mt-16">
          <${Icon} name="xCircle" size=${18} />
          <div><strong>Registro rechazado</strong>${user.rejectionReason}</div>
        </div>` : null}
      </div>` : null}

      ${tab === 'prestamos' ? html`<div>
        ${summary.current.length === 0
          ? html`<p className="small muted mb-16">No tiene préstamos activos.</p>`
          : html`<h3 className="mb-8" style=${{ fontSize: '16px' }}>Préstamos activos</h3>
              <${DataTable} columns=${currentColumns} rows=${summary.current} rowKey=${function (l) { return l.id; }} />`}
        <h3 className="mt-24 mb-8" style=${{ fontSize: '16px' }}>Historial</h3>
        ${summary.history.length === 0
          ? html`<p className="small muted">Sin movimientos anteriores.</p>`
          : html`<div className="table-wrap">
              <table className="table">
                <thead><tr><th>Libro</th><th>Periodo</th><th>Estado</th><th>Retraso</th></tr></thead>
                <tbody>
                  ${summary.history.map(function (loan) {
                    const book = findBook(db, loan.bookId);
                    return html`<tr key=${loan.id}>
                      <td data-label="Libro">${book ? book.title : '—'}</td>
                      <td data-label="Periodo">${H.formatDate(loan.pickupDate)} – ${H.formatDate(loan.dueDate)}</td>
                      <td data-label="Estado"><${StatusBadge} status=${loan.status} /></td>
                      <td data-label="Retraso">${loan.wasLate ? loan.lateDaysAtReturn + ' días' : 'Sin retraso'}</td>
                    </tr>`;
                  })}
                </tbody>
              </table>
            </div>`}
      </div>` : null}

      ${tab === 'advertencias' ? html`<div className="stack-sm">
        ${summary.allWarnings.length === 0
          ? html`<p className="small muted">No tiene advertencias registradas.</p>`
          : summary.allWarnings.map(function (warning) {
              return html`<div key=${warning.id} className=${'warning-item' + (warning.revokedAt ? ' is-revoked' : '')}>
                <div className="warning-head">
                  <span className="warning-title">${warning.reason}</span>
                  <span className="warning-date">${H.formatDateTime(warning.createdAt)}</span>
                </div>
                ${warning.message ? html`<div className="warning-msg">${warning.message}</div>` : null}
                <div className="tiny muted mt-8">Registró: ${warning.by}${warning.revokedAt ? ' · Archivada el ' + H.formatDateTime(warning.revokedAt) : ''}</div>
              </div>`;
            })}
      </div>` : null}

      ${tab === 'sanciones' ? html`<div>
        ${summary.sanctions.length === 0
          ? html`<p className="small muted">No tiene sanciones registradas.</p>`
          : html`<div className="stack-sm">
              ${summary.sanctions.map(function (sanction) {
                return html`<div key=${sanction.id} className="panel panel--flat">
                  <div className="panel-body" style=${{ padding: '12px 14px' }}>
                    <div className="row between wrap">
                      <strong className="small">${sanction.reason}</strong>
                      <span className="tiny muted">${H.formatDateTime(sanction.at)}</span>
                    </div>
                    ${sanction.note ? html`<div className="tiny muted mt-8">${sanction.note}</div>` : null}
                    <div className="tiny mt-8">
                      ${sanction.resolvedAt
                        ? html`<${Badge} tone="green">Resuelta<//> <span className="muted">${B.ui.resolutionText(sanction.resolution || '')}, ${sanction.resolvedBy || ''}, ${H.formatDateTime(sanction.resolvedAt)}</span>`
                        : html`<${Badge} tone="red">Activa<//>`}
                    </div>
                  </div>
                </div>`;
              })}
            </div>`}
      </div>` : null}

      <div className="modal-actions">
        <button type="button" className="btn btn--ghost" onClick=${function () { props.onAction('edit', user); }}>Corregir datos</button>
        <button type="button" className="btn btn--ghost" onClick=${function () { props.onAction('password', user); }}>Restablecer contraseña</button>
        <span className="grow"></span>
        ${user.status === 'pendiente' ? html`
          <button type="button" className="btn btn--danger-quiet" onClick=${function () { props.onAction('reject', user); }}>Rechazar matrícula</button>
          <button type="button" className="btn btn--success" onClick=${function () { props.onAction('approve', user); }}>Aprobar matrícula</button>
        ` : null}
        ${user.status === 'activo' ? html`
          <button type="button" className="btn btn--secondary" onClick=${function () { props.onAction('warn', user); }}>Advertencia</button>
          <button type="button" className="btn btn--danger" onClick=${function () { props.onAction('suspend', user); }}>Suspender cuenta</button>
        ` : null}
        ${user.status === 'suspendido' ? html`
          <button type="button" className="btn btn--success" onClick=${function () { props.onAction('reactivate', user); }}>Reactivar cuenta</button>
        ` : null}
        ${user.status === 'rechazado' ? html`
          <button type="button" className="btn btn--success" onClick=${function () { props.onAction('approve', user); }}>Aprobar registro</button>
        ` : null}
        <button type="button" className="btn btn--secondary" onClick=${props.onClose}>Cerrar</button>
      </div>
    <//>`;
  }

  function AdminUsers() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const [query, setQuery] = usePersistentState('usuarios.query', '');
    const [type, setType] = usePersistentState('usuarios.type', '');
    const [status, setStatus] = usePersistentState('usuarios.status', '');
    const [detailId, setDetailId] = useState(null);
    const [action, setAction] = useState(null);

    const users = useMemo(function () {
      return db.users.filter(function (user) {
        if (user.role === 'admin') return false;
        if (type && user.type !== type) return false;
        if (status === 'sancionados') {
          if (!(user.sanctions || []).length) return false;
        } else if (status && user.status !== status) {
          return false;
        }
        return H.matches(query, [user.name, user.email, user.matricula, user.institution, user.career]);
      }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }); });
    }, [db, query, type, status]);

    function openAction(kind, user) {
      setAction({ kind: kind, userId: user.id });
      setDetailId(null);
    }

    const columns = [
      {
        key: 'user', label: 'Usuario',
        render: function (user) {
          return html`<div className="user-cell">
            <${Avatar} user=${user} size="sm" />
            <div className="user-cell-text">
              <div className="user-cell-name">${user.name}</div>
              <div className="user-cell-sub">${user.email}</div>
            </div>
          </div>`;
        }
      },
      {
        key: 'type', label: 'Tipo y matrícula',
        render: function (user) {
          return html`<div>${B.data.USER_TYPES[user.type].short}<div className="cell-muted tiny">${user.matricula || 'Sin matrícula'}</div></div>`;
        }
      },
      { key: 'status', label: 'Estado', render: function (user) { return html`<${StatusBadge} kind="user" status=${user.status} />`; } },
      {
        key: 'loans', label: 'Préstamos',
        render: function (user) {
          const summary = B.services.userSummary(user.id);
          return html`<div><strong>${summary.current.length}</strong> activos<div className="cell-muted tiny">${summary.loans.length} en total</div></div>`;
        }
      },
      {
        key: 'warnings', label: 'Advertencias',
        render: function (user) {
          const count = B.services.activeWarnings(db, user).length;
          return count > 0 ? html`<${Badge} tone="amber">${count}<//>` : html`<span className="muted">—</span>`;
        }
      },
      {
        key: 'actions', label: 'Acciones', className: 'cell-actions',
        render: function (user) {
          return html`<button type="button" className="btn btn--secondary btn--sm" onClick=${function () { setDetailId(user.id); }}>Gestionar</button>`;
        }
      }
    ];

    const actionUser = action ? findUser(db, action.userId) : null;

    return html`<div>
      <${PageHead} title="Usuarios"
        description="Valida matrículas, revisa el cumplimiento y administra advertencias y sanciones."
        actions=${html`<button type="button" className="btn btn--secondary" disabled=${users.length === 0}
          onClick=${function () {
            exportCSV('usuarios', ['Nombre', 'Correo', 'Tipo', 'Matrícula', 'Institución', 'Estado', 'Préstamos activos', 'Préstamos totales', 'Advertencias vigentes', 'Sanciones', 'Motivo de la suspensión'],
              users.map(function (user) {
                const summary = B.services.userSummary(user.id);
                return [user.name, user.email, B.data.USER_TYPES[user.type].short, user.matricula || '', user.institution || '',
                  user.status, summary.current.length, summary.loans.length, summary.warnings.length, summary.sanctions.length,
                  user.suspension ? user.suspension.reason : ''];
              }));
            app.notify('Se descargó la lista en CSV.', 'success');
          }}>
          <${Icon} name="download" size=${16} /> Exportar lista
        </button>`} />

      <div className="filters-bar">
        <div className="filter-search">
          <${Icon} name="search" size=${17} />
          <input className="input" type="search" value=${query} placeholder="Buscar por nombre, correo o matrícula"
            aria-label="Buscar usuarios" onChange=${function (e) { setQuery(e.target.value); }} />
        </div>
        <select className="select" value=${type} aria-label="Filtrar por tipo de usuario"
          onChange=${function (e) { setType(e.target.value); }}>
          <option value="">Todos los tipos</option>
          ${Object.keys(B.data.USER_TYPES).map(function (key) {
            return html`<option key=${key} value=${key}>${B.data.USER_TYPES[key].short}</option>`;
          })}
        </select>
        <select className="select" value=${status} aria-label="Filtrar por estado"
          onChange=${function (e) { setStatus(e.target.value); }}>
          <option value="">Todos los estados</option>
          <option value="activo">Activa</option>
          <option value="pendiente">Por validar</option>
          <option value="suspendido">Suspendida</option>
          <option value="rechazado">Rechazada</option>
          <option value="sancionados">Con sanciones en su historial</option>
        </select>
      </div>

      ${users.length === 0
        ? html`<${Empty} icon="users" title="Ninguna cuenta coincide con los filtros"
            message="Cambia el tipo o el estado, o busca por nombre, correo o matrícula."
            action=${html`<button type="button" className="btn btn--secondary"
              onClick=${function () { setQuery(''); setType(''); setStatus(''); }}>Quitar filtros</button>`} />`
        : html`<div className="panel" style=${{ overflow: 'hidden' }}>
            <${DataTable} columns=${columns} rows=${users} rowKey=${function (u) { return u.id; }} />
          </div>`}

      ${detailId ? html`<${UserDetailModal} userId=${detailId}
        onClose=${function () { setDetailId(null); }}
        onAction=${openAction} />` : null}

      ${action && action.kind === 'approve' && actionUser ? html`<${ConfirmAction}
        title=${actionUser.type === 'visitante' ? 'Aprobar registro' : 'Aprobar matrícula'} subtitle=${actionUser.name}
        onClose=${function () { setAction(null); }} notice="Cuenta validada y activada."
        message=${(actionUser.matricula
          ? 'Confirma que verificaste la matrícula ' + actionUser.matricula + ' y que los datos coinciden con la persona registrada.'
          : 'Confirma que verificaste la identificación de la persona registrada.') + ' El usuario podrá solicitar préstamos de inmediato.'}
        note=${html`<div className="callout callout--info mb-16">
          <${Icon} name="idCard" size=${18} />
          <div>Tipo de cuenta: ${B.data.USER_TYPES[actionUser.type].label}. ${actionUser.institution ? 'Institución: ' + actionUser.institution + '.' : ''}</div>
        </div>`}
        confirmLabel="Aprobar cuenta"
        onConfirm=${function () { return B.services.approveMatricula(app.user.id, actionUser.id); }} />` : null}

      ${action && action.kind === 'reject' && actionUser ? html`<${ReasonAction}
        title="Rechazar matrícula" subtitle=${actionUser.name}
        onClose=${function () { setAction(null); }} notice="Registro rechazado."
        label="Motivo del rechazo" submitLabel="Rechazar registro"
        onSubmit=${function (reason) { return B.services.rejectMatricula(app.user.id, actionUser.id, reason); }} />` : null}

      ${action && action.kind === 'edit' && actionUser ? html`<${EditUserModal} user=${actionUser} onClose=${function () { setAction(null); }} />` : null}
      ${action && action.kind === 'password' && actionUser ? html`<${ResetPasswordModal} user=${actionUser} onClose=${function () { setAction(null); }} />` : null}
      ${action && action.kind === 'warn' && actionUser ? html`<${WarnModal} user=${actionUser} onClose=${function () { setAction(null); }} />` : null}
      ${action && action.kind === 'suspend' && actionUser ? html`<${SuspendModal} user=${actionUser} onClose=${function () { setAction(null); }} />` : null}
      ${action && action.kind === 'reactivate' && actionUser ? html`<${ReactivateModal} user=${actionUser} onClose=${function () { setAction(null); }} />` : null}
    </div>`;
  }

  function EditUserModal(props) {
    const app = useApp();
    const user = props.user;
    const [form, setForm] = useState({
      name: user.name, matricula: user.matricula || '', career: user.career || '', institution: user.institution || ''
    });
    function update(key, value) {
      setForm(function (current) { return Object.assign({}, current, { [key]: value }); });
    }
    return html`<${ActionForm} title="Corregir datos" subtitle=${B.data.USER_TYPES[user.type].label}
      onClose=${props.onClose} size="wide" submitLabel="Guardar cambios" notice="Datos del usuario actualizados."
      onSubmit=${function () { return B.services.adminUpdateUser(app.user.id, user.id, form); }}>
      <div className="callout callout--info mb-16">
        <${Icon} name="info" size=${18} />
        <div>Estos datos solo los puede modificar la biblioteca. El cambio queda en el historial y se notifica al usuario.</div>
      </div>
      <div className="form-grid">
        <div className="span-2">
          <${Field} label="Nombre completo" htmlFor="eu-name" required>
            <input id="eu-name" className="input" maxLength="90" value=${form.name}
              onChange=${function (e) { update('name', e.target.value); }} />
          <//>
        </div>
        ${user.type !== 'visitante' ? html`
          <${Field} label="Matrícula" htmlFor="eu-matricula" required>
            <input id="eu-matricula" className="input" maxLength="16" value=${form.matricula}
              onChange=${function (e) { update('matricula', e.target.value.toUpperCase()); }} />
          <//>
          <${Field} label="Programa educativo" htmlFor="eu-career" required>
            <input id="eu-career" className="input" maxLength="120" value=${form.career}
              onChange=${function (e) { update('career', e.target.value); }} />
          <//>` : null}
        ${user.type === 'externa' ? html`<div className="span-2">
          <${Field} label="Institución de procedencia" htmlFor="eu-institution" required>
            <input id="eu-institution" className="input" maxLength="120" value=${form.institution}
              onChange=${function (e) { update('institution', e.target.value); }} />
          <//>
        </div>` : null}
      </div>
    <//>`;
  }

  function ResetPasswordModal(props) {
    const app = useApp();
    const user = props.user;
    const [password, setPassword] = useState('');
    return html`<${ActionForm} title="Restablecer contraseña" subtitle=${user.name}
      onClose=${props.onClose} submitLabel="Asignar contraseña temporal"
      notice="Contraseña temporal asignada."
      onSubmit=${function () { return B.services.resetPassword(app.user.id, user.id, password); }}>
      <div className="callout callout--warn mb-16">
        <${Icon} name="shield" size=${18} />
        <div>Hazlo solo después de identificar a la persona en el mostrador. Entrégale la contraseña en persona; el sistema le pedirá cambiarla desde su perfil.</div>
      </div>
      <${Field} label="Contraseña temporal" htmlFor="rp-password" required hint="Mínimo 8 caracteres, con letras y números.">
        <${PasswordInput} id="rp-password" autoComplete="new-password" value=${password} onChange=${setPassword} />
      <//>
    <//>`;
  }

  function WarnModal(props) {
    const app = useApp();
    const [reason, setReason] = useState('Retraso en la devolución');
    const [message, setMessage] = useState('');
    const user = props.user;

    return html`<${ActionForm} title="Registrar advertencia"
      subtitle=${user.name + ' · ' + (user.matricula || 'Sin matrícula')}
      onClose=${props.onClose} notice="Advertencia registrada y notificada al usuario." size="wide"
      submitLabel="Registrar advertencia"
      onSubmit=${function () { return B.services.issueWarning(app.user.id, user.id, { reason: reason, message: message }); }}>
      <div className="callout callout--warn mb-16">
        <${Icon} name="alert" size=${18} />
        <div>El usuario recibirá un aviso en su cuenta. Al acumular ${B.store.getDb().settings.warningLimit} advertencias vigentes, la cuenta se suspende automáticamente.</div>
      </div>
      <div className="form-grid">
        <div className="span-2">
          <${Field} label="Motivo" htmlFor="warn-reason" required>
            <select id="warn-reason" className="select" value=${reason}
              onChange=${function (e) { setReason(e.target.value); }}>
              <option>Retraso en la devolución</option>
              <option>Incumplimiento de las normas de entrega</option>
              <option>Daño al material</option>
              <option>Uso indebido del ejemplar</option>
              <option>Acumulación de retrasos</option>
            </select>
          <//>
        </div>
        <div className="span-2">
          <${Field} label="Mensaje para el usuario" htmlFor="warn-message"
            hint="Explica con claridad qué ocurrió y qué debe hacer.">
            <textarea id="warn-message" className="textarea" maxLength="500" value=${message}
              onChange=${function (e) { setMessage(e.target.value); }}
              placeholder="Por ejemplo: el libro se devolvió tres días después de la fecha comprometida."></textarea>
          <//>
        </div>
      </div>
    <//>`;
  }

  function SuspendModal(props) {
    const app = useApp();
    const user = props.user;
    const [cause, setCause] = useState('normas');
    const [note, setNote] = useState('');

    return html`<${ActionForm} title="Suspender cuenta" subtitle=${user.name}
      onClose=${props.onClose} tone="danger" size="wide"
      notice="Cuenta suspendida y usuario notificado."
      submitLabel="Suspender cuenta"
      onSubmit=${function () { return B.services.suspendUser(app.user.id, user.id, { cause: cause, note: note }); }}>
      <div className="callout callout--danger mb-16">
        <${Icon} name="ban" size=${19} />
        <div>La cuenta no podrá solicitar préstamos mientras esté suspendida. El motivo se mostrará al usuario en su perfil y en sus notificaciones.</div>
      </div>
      <div className="form-grid">
        <div className="span-2">
          <${Field} label="Motivo de la suspensión" htmlFor="susp-cause" required>
            <select id="susp-cause" className="select" value=${cause}
              onChange=${function (e) { setCause(e.target.value); }}>
              <option value="libro">No devolver un libro</option>
              <option value="normas">Incumplir las normas de entrega</option>
              <option value="retrasos">Acumular retrasos</option>
              <option value="otras">Incumplir otras reglas de la biblioteca</option>
            </select>
          <//>
        </div>
        <div className="span-2">
          <${Field} label="Explicación" htmlFor="susp-note" hint="Este texto lo verá el usuario.">
            <textarea id="susp-note" className="textarea" maxLength="500" value=${note}
              onChange=${function (e) { setNote(e.target.value); }}
              placeholder="Describe los hechos y las condiciones para reactivar la cuenta."></textarea>
          <//>
        </div>
      </div>
    <//>`;
  }

  function ReactivateModal(props) {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const user = props.user;
    const pending = db.loans.filter(function (loan) {
      return loan.userId === user.id && (loan.status === 'vencido' || (loan.status === 'extraviado' && !loan.settledAt));
    });
    const [resolution, setResolution] = useState(pending.length ? (db.settings.fineEnabled ? 'multa_pagada' : 'decision') : 'devolucion');
    const [note, setNote] = useState('');
    const suspension = user.suspension || {};

    return html`<${ActionForm} title="Reactivar cuenta" subtitle=${user.name}
      onClose=${props.onClose} size="wide"
      notice="Cuenta reactivada."
      submitLabel="Reactivar cuenta"
      onSubmit=${function () { return B.services.reactivateUser(app.user.id, user.id, { resolution: resolution, note: note }); }}>
      <div className="detail-grid mb-16">
        <div><div className="detail-label">Motivo de la suspensión</div><div className="detail-value">${suspension.reason || 'No registrado'}</div></div>
        <div><div className="detail-label">Fecha</div><div className="detail-value">${H.formatDateTime(suspension.at)}</div></div>
        <div className="detail-full"><div className="detail-label">Observaciones</div><div className="detail-value">${suspension.note || 'Sin observaciones.'}</div></div>
      </div>

      ${pending.length ? html`<div className="callout callout--warn mb-16">
        <${Icon} name="alert" size=${18} />
        <div>
          <strong>Ejemplares pendientes</strong>
          ${pending.map(function (loan) {
            const book = findBook(db, loan.bookId);
            return html`<div key=${loan.id} className="small">${book ? book.title : 'Libro'}, folio ${loan.code} (${B.services.STATUS[loan.status].toLowerCase()})</div>`;
          })}
          Si el usuario entregó el libro, registra primero la devolución en Solicitudes y préstamos: la cuenta se reactiva sola. El pago de la multa salda los ejemplares reportados como no devueltos y los descuenta del inventario; si alguno aparece después, al registrar su devolución vuelve al catálogo. Los préstamos vencidos siguen pendientes hasta que se devuelvan.
        </div>
      </div>` : null}

      <div className="form-grid">
        <div className="span-2">
          <${Field} label="Forma de resolución" htmlFor="react-resolution" required>
            <select id="react-resolution" className="select" value=${resolution}
              onChange=${function (e) { setResolution(e.target.value); }}>
              <option value="devolucion">Devolución del ejemplar</option>
              ${db.settings.fineEnabled ? html`<option value="multa_pagada">Pago de la multa</option>` : null}
              <option value="decision">Decisión administrativa</option>
            </select>
          <//>
        </div>
        <div className="span-2">
          <${Field} label="Nota de autorización" htmlFor="react-note"
            hint="Queda registrada en el historial junto con tu nombre y la fecha.">
            <textarea id="react-note" className="textarea" maxLength="500" value=${note}
              onChange=${function (e) { setNote(e.target.value); }}
              placeholder="Por ejemplo: el usuario entregó el ejemplar en buen estado."></textarea>
          <//>
        </div>
      </div>
      <p className="tiny muted mt-12">Al reactivar, las advertencias vigentes quedan archivadas en el historial del usuario.</p>
    <//>`;
  }

  B.ui.AdminUsers = AdminUsers;
})(window);
