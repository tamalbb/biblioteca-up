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
  function AdminSettings() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const settings = db.settings;
    const [form, setForm] = useState(function () {
      return Object.assign({}, settings, { limitSteps: settings.limitSteps.map(function (s) { return Object.assign({}, s); }) });
    });
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const [pendingImport, setPendingImport] = useState(null);
    const importRef = useRef(null);

    function update(key, value) {
      setForm(function (current) {
        const next = Object.assign({}, current);
        next[key] = value;
        return next;
      });
      setSaved(false);
    }

    function updateStep(index, key, value) {
      setForm(function (current) {
        const steps = current.limitSteps.map(function (step, i) {
          if (i !== index) return step;
          return Object.assign({}, step, { [key]: value });
        });
        return Object.assign({}, current, { limitSteps: steps });
      });
      setSaved(false);
    }

    function addStep() {
      setForm(function (current) {
        const last = current.limitSteps[current.limitSteps.length - 1];
        return Object.assign({}, current, {
          limitSteps: current.limitSteps.concat([{ returns: (Number(last.returns) || 0) + 1, limit: Math.min(Number(current.maxBooksPerUser) || 5, (Number(last.limit) || 1) + 1) }])
        });
      });
    }

    function removeStep(index) {
      setForm(function (current) {
        if (current.limitSteps.length <= 2) return current;
        return Object.assign({}, current, {
          limitSteps: current.limitSteps.filter(function (_, i) { return i !== index; })
        });
      });
    }

    function submit(event) {
      event.preventDefault();
      setError('');
      try {
        B.services.updateSettings(app.user.id, form);
        setSaved(true);
        app.notify('Configuración actualizada.', 'success');
      } catch (err) {
        setError(err.message);
      }
    }

    async function onImport(event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      try {
        const text = await H.readTextFile(file);
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.books) || !Array.isArray(parsed.loans)) {
          throw H.AppError('El archivo no tiene el formato de respaldo de la biblioteca.', 'IMPORT_INVALID');
        }
        setPendingImport(parsed);
      } catch (err) {
        app.notify(err && err.name === 'AppError' ? err.message : 'El archivo no es un respaldo válido (JSON).', 'error');
      }
    }

    function downloadBackup() {
      function write() {
        H.download('biblioteca-up-respaldo-' + H.todayISO() + '.json',
          JSON.stringify(B.store.getDb(), null, 2));
      }
      if (B.images && B.images.hydrate) B.images.hydrate().then(write, write);
      else write();
    }

    // Los errores se muestran dentro de la ventana de confirmación.
    function doImport() {
      B.store.replaceDb(pendingImport);
      B.ui.clearViewMemory();
      app.navigate('admin');
      if (B.images && B.images.hydrate) B.images.hydrate();
    }

    return html`<div>
      <${PageHead} title="Configuración"
        description="Define plazos, tolerancia, advertencias y la forma en que crece el límite de préstamo."
        actions=${html`<button type="button" className="btn btn--secondary" onClick=${downloadBackup}>
          <${Icon} name="download" size=${16} /> Descargar respaldo</button>`} />

      <form onSubmit=${submit} noValidate className="stack">
        ${error ? html`<div className="callout callout--danger">
          <${Icon} name="alert" size=${18} /><div>${error}</div>
        </div>` : null}
        ${saved ? html`<div className="callout callout--success">
          <${Icon} name="checkCircle" size=${18} /><div>Los cambios se guardaron correctamente.</div>
        </div>` : null}

        <div className="panel">
          <div className="panel-head"><h2>Datos institucionales</h2></div>
          <div className="panel-body form-grid">
            <${Field} label="Institución" htmlFor="set-institution">
              <input id="set-institution" className="input" maxLength="120" value=${form.institutionName}
                onChange=${function (e) { update('institutionName', e.target.value); }} />
            <//>
            <${Field} label="Nombre de la biblioteca" htmlFor="set-library">
              <input id="set-library" className="input" maxLength="120" value=${form.libraryName}
                onChange=${function (e) { update('libraryName', e.target.value); }} />
            <//>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><h2>Plazos y advertencias</h2></div>
          <div className="panel-body settings-grid">
            <${Field} label="Plazo máximo de préstamo (días)" htmlFor="set-loandays"
              hint="Entre 7 y 30 días. No se permiten plazos mayores a un mes.">
              <input id="set-loandays" className="input" type="number" min="7" max="30" value=${form.loanDays}
                onChange=${function (e) { update('loanDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Días de tolerancia" htmlFor="set-grace"
              hint="Días de retraso antes de registrar una advertencia.">
              <input id="set-grace" className="input" type="number" min="0" max="15" value=${form.graceDays}
                onChange=${function (e) { update('graceDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Avisos para suspender" htmlFor="set-warnlimit"
              hint="Al llegar a este número de advertencias vigentes la cuenta se bloquea.">
              <input id="set-warnlimit" className="input" type="number" min="1" max="5" value=${form.warningLimit}
                onChange=${function (e) { update('warningLimit', Number(e.target.value)); }} />
            <//>
            <${Field} label="Vigencia de advertencias (días)" htmlFor="set-warnexpiry">
              <input id="set-warnexpiry" className="input" type="number" min="30" max="730" value=${form.warningExpiryDays}
                onChange=${function (e) { update('warningExpiryDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Días entre avisos" htmlFor="set-interval"
              hint="Mientras el préstamo siga vencido se emite un aviso nuevo cada tantos días.">
              <input id="set-interval" className="input" type="number" min="1" max="30" value=${form.warningIntervalDays}
                onChange=${function (e) { update('warningIntervalDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Espera de ejemplares apartados (días)" htmlFor="set-hold"
              hint="Si no se recoge en ese plazo, la solicitud se cancela y el ejemplar se libera. Con 0 nunca se libera solo.">
              <input id="set-hold" className="input" type="number" min="0" max="14" value=${form.holdDays}
                onChange=${function (e) { update('holdDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Días para recoger" htmlFor="set-pickup"
              hint="Ventana máxima para elegir la fecha de recogida.">
              <input id="set-pickup" className="input" type="number" min="1" max="14" value=${form.pickupWindowDays}
                onChange=${function (e) { update('pickupWindowDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Aviso previo de devolución (días)" htmlFor="set-duesoon">
              <input id="set-duesoon" className="input" type="number" min="1" max="14" value=${form.dueSoonDays}
                onChange=${function (e) { update('dueSoonDays', Number(e.target.value)); }} />
            <//>
            <${Field} label="Límite máximo de libros" htmlFor="set-maxbooks"
              hint="Tope absoluto por usuario.">
              <input id="set-maxbooks" className="input" type="number" min="1" max="10" value=${form.maxBooksPerUser}
                onChange=${function (e) { update('maxBooksPerUser', Number(e.target.value)); }} />
            <//>
            <label className="checkbox span-all">
              <input type="checkbox" checked=${!!form.fineEnabled}
                onChange=${function (e) { update('fineEnabled', e.target.checked); }} />
              <span>Permitir reactivar cuentas por pago de multa. El cobro se registra fuera del sistema; aquí solo queda quién lo autorizó.</span>
            </label>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><h2>Límite progresivo</h2></div>
          <div className="panel-body">
            <p className="small muted mb-16">
              El límite aumenta según las devoluciones completadas a tiempo. Los retrasos recientes y las advertencias vigentes lo reducen temporalmente.
            </p>
            <table className="limit-table">
              <thead><tr><th>Devoluciones a tiempo</th><th>Libros permitidos</th><th></th></tr></thead>
              <tbody>
                ${form.limitSteps.map(function (step, index) {
                  return html`<tr key=${index}>
                    <td><input className="input" type="number" min="0" value=${step.returns}
                      onChange=${function (e) { updateStep(index, 'returns', Number(e.target.value)); }} /></td>
                    <td><input className="input" type="number" min="1" max=${form.maxBooksPerUser} value=${step.limit}
                      onChange=${function (e) { updateStep(index, 'limit', Number(e.target.value)); }} /></td>
                    <td><button type="button" className="btn btn--ghost btn--sm" disabled=${form.limitSteps.length <= 2}
                      onClick=${function () { removeStep(index); }}>Quitar</button></td>
                  </tr>`;
                })}
              </tbody>
            </table>
            <button type="button" className="btn btn--secondary btn--sm mt-12" onClick=${addStep}>
              <${Icon} name="plus" size=${14} /> Agregar nivel
            </button>
          </div>
        </div>

        <div className="row" style=${{ justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn--primary btn--lg">Guardar configuración</button>
        </div>
      </form>

      <${StaffPanel} />

      <div className="panel mt-24">
        <div className="panel-head"><h2>Respaldo de datos</h2></div>
        <div className="panel-body">
          <p className="small muted mb-16">
            Los datos se guardan en el navegador de este equipo. Descarga un respaldo antes de cambiar de dispositivo o de limpiar el almacenamiento.
            El archivo incluye los datos personales de las cuentas: guárdalo en un lugar seguro.
            Para trabajar desde varias computadoras se necesita conectar la aplicación a un servidor con base de datos.
          </p>
          <div className="row wrap">
            <button type="button" className="btn btn--secondary" onClick=${downloadBackup}>
              <${Icon} name="download" size=${16} /> Descargar respaldo</button>
            <button type="button" className="btn btn--secondary" onClick=${function () { if (importRef.current) importRef.current.click(); }}>
              <${Icon} name="upload" size=${16} /> Restaurar respaldo
            </button>
            <input ref=${importRef} type="file" accept="application/json,.json" className="hide" onChange=${onImport} />
          </div>
          <p className="tiny muted mt-12">Versión ${B.config.version} · ${db.users.length} usuarios · ${db.books.length} libros · ${db.loans.length} préstamos.</p>
        </div>
      </div>

      ${pendingImport ? html`<${ConfirmAction}
        title="Restaurar respaldo" subtitle="Esta acción reemplaza todos los datos actuales"
        onClose=${function () { setPendingImport(null); }} tone="danger" confirmLabel="Restaurar respaldo"
        notice="Respaldo restaurado."
        message=${'El archivo contiene ' + pendingImport.users.length + ' usuarios, ' + pendingImport.books.length + ' libros y ' + pendingImport.loans.length + ' préstamos. Reemplazará toda la información actual y no se puede deshacer. Descarga antes un respaldo de los datos actuales si quieres conservarlos.'}
        onConfirm=${doImport} />` : null}
    </div>`;
  }

  // Cuentas del personal con acceso al panel administrativo.
  function StaffPanel() {
    const app = useApp();
    const state = useDb();
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState({ name: '', email: '', password: '' });
    const staff = state.db.users.filter(function (u) { return u.role === 'admin'; });

    function update(key, value) {
      setForm(function (current) { return Object.assign({}, current, { [key]: value }); });
    }

    return html`<div className="panel mt-24">
      <div className="panel-head">
        <h2>Personal con acceso administrativo</h2>
        <button type="button" className="btn btn--secondary btn--sm" onClick=${function () { setForm({ name: '', email: '', password: '' }); setOpen(true); }}>
          <${Icon} name="userPlus" size=${15} /> Agregar
        </button>
      </div>
      <div className="panel-body">
        <div className="stack-sm">
          ${staff.map(function (member) {
            return html`<div key=${member.id} className="user-cell">
              <${Avatar} user=${member} size="sm" />
              <div className="user-cell-text">
                <div className="user-cell-name">${member.name}${member.id === app.user.id ? ' (tú)' : ''}</div>
                <div className="user-cell-sub">${member.email}. Último acceso: ${member.lastLoginAt ? H.formatDateTime(member.lastLoginAt) : 'sin registro'}</div>
              </div>
            </div>`;
          })}
        </div>
      </div>
      ${open ? html`<${ActionForm} title="Agregar personal administrativo"
        onClose=${function () { setOpen(false); }} submitLabel="Crear cuenta" notice="Cuenta administradora creada."
        onSubmit=${function () { B.services.createAdmin(app.user.id, form); }}>
        <div className="callout callout--warn mb-16">
          <${Icon} name="shield" size=${18} />
          <div>Esta cuenta podrá aprobar préstamos, sancionar usuarios y cambiar la configuración. Créala solo para personal de la biblioteca.</div>
        </div>
        <div className="form-section">
          <${Field} label="Nombre completo" htmlFor="st-name" required>
            <input id="st-name" className="input" maxLength="90" value=${form.name}
              onChange=${function (e) { update('name', e.target.value); }} />
          <//>
          <${Field} label="Correo electrónico" htmlFor="st-email" required>
            <input id="st-email" className="input" type="email" maxLength="120" value=${form.email}
              onChange=${function (e) { update('email', e.target.value); }} />
          <//>
          <${Field} label="Contraseña temporal" htmlFor="st-password" required
            hint="Mínimo 8 caracteres, con letras y números. La persona deberá cambiarla al entrar.">
            <${PasswordInput} id="st-password" autoComplete="new-password" value=${form.password}
              onChange=${function (value) { update('password', value); }} />
          <//>
        </div>
      <//>` : null}
    </div>`;
  }



  B.ui.AdminSettings = AdminSettings;
})(window);
