/* Pantalla de acceso y registro. La validación de datos se repite en la
   capa de servicios; aquí solo se anticipan los errores más comunes. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const React = global.React;
  const html = B.ui.html;
  const { useState, useEffect } = React;
  const { Icon, Field, PasswordInput, useApp } = B.ui;

  function LoginPanel(props) {
    const app = useApp();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [help, setHelp] = useState(false);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);

    async function sendReset() {
      setError('');
      setSent(false);
      if (!H.isValidEmail(email)) {
        setError('Escribe tu correo electrónico para enviarte el enlace.');
        return;
      }
      setSending(true);
      try {
        await B.store.requestPasswordReset(email);
        setSent(true);
      } catch (err) {
        setError(err.message);
      } finally {
        setSending(false);
      }
    }

    async function submit(event) {
      if (event) event.preventDefault();
      if (loading) return;
      setError('');
      if (!H.isValidEmail(email)) {
        setError('Escribe un correo electrónico válido.');
        return;
      }
      if (!password) {
        setError('Escribe tu contraseña.');
        return;
      }
      setLoading(true);
      try {
        const userId = await B.services.login(email, password);
        const user = B.store.getDb().users.find(function (u) { return u.id === userId; });
        app.notify('Sesión iniciada como ' + user.name + '.', 'success');
        app.navigate(user.role === 'admin' ? 'admin' : 'inicio');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    return html`<div>
      <h1>Inicia sesión</h1>
      <p className="auth-sub">Consulta el catálogo, solicita préstamos y revisa el estado de tu cuenta.</p>

      <div className="auth-tabs" role="tablist">
        <button type="button" className="auth-tab is-active" role="tab" aria-selected="true">Ingresar</button>
        <button type="button" className="auth-tab" role="tab" aria-selected="false" onClick=${props.onRegister}>Crear cuenta</button>
      </div>

      ${error ? html`<div className="callout callout--danger mb-16">
        <${Icon} name="alert" size=${18} />
        <div>${error}</div>
      </div>` : null}

      <form className="auth-form" onSubmit=${submit} noValidate>
        <${Field} label="Correo electrónico" htmlFor="login-email" required>
          <input id="login-email" className="input" type="email" autoComplete="email"
            value=${email} onChange=${function (e) { setEmail(e.target.value); }}
            placeholder="nombre@correo.mx" />
        <//>
        <${Field} label="Contraseña" htmlFor="login-password" required>
          <${PasswordInput} id="login-password" value=${password} onChange=${setPassword}
            placeholder="Tu contraseña" />
        <//>
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled=${loading}>
          ${loading ? 'Verificando…' : 'Iniciar sesión'}
        </button>
        <button type="button" className="btn--link auth-help-link" aria-expanded=${help}
          onClick=${function () { setHelp(!help); }}>¿Olvidaste tu contraseña?</button>
        ${help ? html`<div className="callout callout--info">
          <${Icon} name="key" size=${18} />
          <div>
            ${sent
              ? 'Si el correo está registrado, recibirás un enlace en unos minutos. Revisa también la carpeta de correo no deseado.'
              : 'Escribe tu correo arriba y te enviaremos un enlace para crear una contraseña nueva. Si no tienes acceso a ese correo, acude al mostrador de la biblioteca.'}
            ${sent ? null : html`<div className="mt-8">
              <button type="button" className="btn btn--secondary btn--sm" disabled=${sending} onClick=${sendReset}>
                ${sending ? 'Enviando…' : 'Enviar enlace'}
              </button>
            </div>`}
          </div>
        </div>` : null}
      </form>

      <p className="auth-switch">
        ¿Aún no tienes cuenta?${' '}
        <button type="button" className="btn--link" onClick=${props.onRegister}>Regístrate aquí</button>
      </p>
    </div>`;
  }

  const EMPTY = {
    type: 'institucional', name: '', email: '', password: '', confirm: '',
    matricula: '', career: '', institution: '', phone: '', idType: 'INE',
    idNumber: '', address: '', terms: false
  };

  function RegisterPanel(props) {
    const app = useApp();
    const [form, setForm] = useState(EMPTY);
    const [errors, setErrors] = useState({});
    const [generalError, setGeneralError] = useState('');
    const [loading, setLoading] = useState(false);

    function update(key, value) {
      setForm(function (current) {
        const next = Object.assign({}, current);
        next[key] = value;
        return next;
      });
      setErrors(function (current) {
        const next = Object.assign({}, current);
        delete next[key];
        delete next.general;
        return next;
      });
    }

    function selectType(type) {
      setForm(function (current) {
        return Object.assign({}, current, { type: type });
      });
      setErrors({});
      setGeneralError('');
    }

    function validate() {
      const next = {};
      if (form.name.trim().length < 3) next.name = 'Escribe tu nombre completo.';
      if (!H.isValidEmail(form.email)) next.email = 'El correo no tiene un formato válido.';
      if (H.passwordProblem(form.password)) next.password = H.passwordProblem(form.password);
      if (form.password !== form.confirm) next.confirm = 'Las contraseñas no coinciden.';
      if (form.type !== 'visitante') {
        if (!H.isValidMatricula(form.matricula)) next.matricula = 'Formato no válido. Ejemplo: 2115164-4.';
        if (form.career.trim().length < 3) next.career = 'Indica tu programa educativo.';
      }
      if (form.type === 'externa' && form.institution.trim().length < 3) {
        next.institution = 'Indica el nombre de tu institución.';
      }
      if (form.type === 'visitante') {
        if (!B.data.ID_TYPES.includes(form.idType)) next.idType = 'Selecciona una identificación.';
        if (form.idNumber.trim().length < 6) next.idNumber = 'Escribe el número de tu identificación.';
      }
      if (form.phone && !H.isValidPhone(form.phone)) next.phone = 'El teléfono no tiene un formato válido.';
      if (!form.terms) next.terms = 'Debes aceptar el reglamento de préstamos.';
      return next;
    }

    async function submit(event) {
      if (event) event.preventDefault();
      if (loading) return;
      setGeneralError('');
      const next = validate();
      setErrors(next);
      if (Object.keys(next).length) {
        // El foco se mueve al primer campo con error una vez pintados los mensajes.
        global.setTimeout(function () {
          const first = document.querySelector('.auth-form [aria-invalid="true"]');
          if (first) first.focus();
        }, 0);
        return;
      }

      setLoading(true);
      try {
        const userId = await B.services.registerUser({
          type: form.type,
          name: form.name,
          email: form.email,
          password: form.password,
          matricula: form.matricula,
          career: form.career,
          institution: form.institution,
          phone: form.phone,
          idType: form.idType,
          idNumber: form.idNumber,
          address: form.address
        });
        const user = B.store.getDb().users.find(function (u) { return u.id === userId; });
        if (user.status === 'pendiente') {
          app.notify('Cuenta creada. Confirma tu correo; tu matrícula quedó pendiente de validación.', 'success');
        } else {
          app.notify('Cuenta creada. Confirma tu correo para solicitar préstamos.', 'success');
        }
        app.navigate('inicio');
      } catch (err) {
        setGeneralError(err.message);
      } finally {
        setLoading(false);
      }
    }

    const typeInfo = B.data.USER_TYPES[form.type];
    const isVisitor = form.type === 'visitante';
    const isExternal = form.type === 'externa';

    return html`<div>
      <h1>Crear una cuenta</h1>
      <p className="auth-sub">Elige el tipo de usuario que corresponde a tu situación.</p>

      <div className="auth-tabs" role="tablist">
        <button type="button" className="auth-tab" role="tab" aria-selected="false" onClick=${props.onLogin}>Ingresar</button>
        <button type="button" className="auth-tab is-active" role="tab" aria-selected="true">Crear cuenta</button>
      </div>

      ${generalError ? html`<div className="callout callout--danger mb-16">
        <${Icon} name="alert" size=${18} />
        <div>${generalError}</div>
      </div>` : null}

      <form className="auth-form" onSubmit=${submit} noValidate>
        <div className="type-options" role="radiogroup" aria-label="Tipo de usuario">
          ${Object.keys(B.data.USER_TYPES).map(function (type) {
            const meta = B.data.USER_TYPES[type];
            return html`<button key=${type} type="button" role="radio" aria-checked=${form.type === type ? 'true' : 'false'}
              className=${'type-option' + (form.type === type ? ' is-selected' : '')}
              onClick=${function () { selectType(type); }}>
              <span className="type-radio"></span>
              <span>
                <span className="type-option-title">${meta.label}</span>
                <span className="type-option-desc">${meta.description}</span>
              </span>
            </button>`;
          })}
        </div>

        <div className="callout callout--info">
          <${Icon} name="info" size=${18} />
          <div>
            <strong>${typeInfo.label}</strong>
            ${form.type === 'institucional'
              ? 'Tu matrícula será verificada por la biblioteca. Mientras esté pendiente no podrás solicitar libros.'
              : isExternal
                ? 'Deberás presentar tu credencial escolar vigente al recoger cada libro. La biblioteca verificará tu matrícula.'
                : 'Podrás solicitar libros presentando ' + (B.store.getDb().settings.visitanteIdNote || 'una identificación oficial') + '.'}
          </div>
        </div>

        <div className="form-grid">
          <div className="span-2">
            <${Field} label="Nombre completo" htmlFor="reg-name" required error=${errors.name}>
              <input id="reg-name" className="input" autoComplete="name" value=${form.name}
                aria-invalid=${errors.name ? 'true' : null} onChange=${function (e) { update('name', e.target.value); }}
                placeholder="Nombre y apellidos" />
            <//>
          </div>
          <div className="span-2">
            <${Field} label="Correo electrónico" htmlFor="reg-email" required error=${errors.email}>
              <input id="reg-email" className="input" type="email" autoComplete="email" value=${form.email}
                aria-invalid=${errors.email ? 'true' : null} onChange=${function (e) { update('email', e.target.value); }}
                placeholder="nombre@correo.mx" />
            <//>
          </div>

          ${!isVisitor ? html`
            <${Field} label="Matrícula" htmlFor="reg-matricula" required error=${errors.matricula}
              hint=${isExternal ? 'La matrícula que te asignó tu institución.' : 'La matrícula de la institución.'}>
              <input id="reg-matricula" className="input" value=${form.matricula}
                aria-invalid=${errors.matricula ? 'true' : null} onChange=${function (e) { update('matricula', e.target.value.toUpperCase()); }}
                placeholder="2115164-4" />
            <//>
            <${Field} label="Programa educativo" htmlFor="reg-career" required error=${errors.career}>
              <input id="reg-career" className="input" value=${form.career}
                aria-invalid=${errors.career ? 'true' : null} onChange=${function (e) { update('career', e.target.value); }}
                placeholder="Ingeniería en Sistemas" />
            <//>
          ` : null}

          ${isExternal ? html`
            <div className="span-2">
              <${Field} label="Institución de procedencia" htmlFor="reg-institution" required error=${errors.institution}>
                <input id="reg-institution" className="input" value=${form.institution}
                  aria-invalid=${errors.institution ? 'true' : null} onChange=${function (e) { update('institution', e.target.value); }}
                  placeholder="Nombre de tu escuela o universidad" />
              <//>
            </div>
          ` : null}

          ${isVisitor ? html`
            <${Field} label="Tipo de identificación" htmlFor="reg-idtype" required error=${errors.idType}>
              <select id="reg-idtype" className="select" value=${form.idType}
                onChange=${function (e) { update('idType', e.target.value); }}>
                ${B.data.ID_TYPES.map(function (item) { return html`<option key=${item} value=${item}>${item}</option>`; })}
              </select>
            <//>
            <${Field} label="Número de identificación" htmlFor="reg-idnumber" required error=${errors.idNumber}>
              <input id="reg-idnumber" className="input" value=${form.idNumber}
                aria-invalid=${errors.idNumber ? 'true' : null} onChange=${function (e) { update('idNumber', e.target.value.toUpperCase()); }}
                placeholder="Número del documento" />
            <//>
            <div className="span-2">
              <${Field} label="Dirección" htmlFor="reg-address" hint="Opcional. Solo para contacto de la biblioteca.">
                <input id="reg-address" className="input" value=${form.address}
                  onChange=${function (e) { update('address', e.target.value); }}
                  placeholder="Calle, número, colonia" />
              <//>
            </div>
          ` : null}

          <${Field} label="Teléfono" htmlFor="reg-phone" error=${errors.phone} hint="Opcional.">
            <input id="reg-phone" className="input" type="tel" autoComplete="tel" value=${form.phone}
              aria-invalid=${errors.phone ? 'true' : null} onChange=${function (e) { update('phone', e.target.value); }}
              placeholder="667 000 0000" />
          <//>

          <${Field} label="Contraseña" htmlFor="reg-password" required error=${errors.password}
            hint="Mínimo 8 caracteres, con letras y números.">
            <${PasswordInput} id="reg-password" autoComplete="new-password" value=${form.password}
              invalid=${!!errors.password} onChange=${function (value) { update('password', value); }} />
          <//>

          <div className="span-2">
            <${Field} label="Confirmar contraseña" htmlFor="reg-confirm" required error=${errors.confirm}>
              <${PasswordInput} id="reg-confirm" autoComplete="new-password" value=${form.confirm}
                invalid=${!!errors.confirm} onChange=${function (value) { update('confirm', value); }} />
            <//>
          </div>
        </div>

        <label className="checkbox">
          <input type="checkbox" checked=${form.terms} aria-invalid=${errors.terms ? 'true' : null}
            onChange=${function (e) { update('terms', e.target.checked); }} />
          <span>
            Acepto el reglamento de préstamos y me comprometo a devolver los libros en la fecha acordada.
            ${errors.terms ? html`<span className="field-error"> ${errors.terms}</span>` : null}
          </span>
        </label>

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled=${loading}>
          ${loading ? 'Creando cuenta…' : 'Crear cuenta'}
        </button>
      </form>

      <p className="auth-switch">
        ¿Ya tienes cuenta?${' '}
        <button type="button" className="btn--link" onClick=${props.onLogin}>Inicia sesión</button>
      </p>
    </div>`;
  }

  // Se abre desde el enlace enviado por correo.
  function ResetPanel(props) {
    const app = useApp();
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    async function submit(event) {
      event.preventDefault();
      if (loading) return;
      setError('');
      const problem = H.passwordProblem(password);
      if (problem) { setError(problem); return; }
      if (password !== confirm) { setError('Las contraseñas no coinciden.'); return; }
      setLoading(true);
      try {
        await B.store.completePasswordReset(props.token, password);
        app.notify('Contraseña actualizada. Ya puedes iniciar sesión.', 'success');
        B.store.clearResetToken();
      } catch (err) {
        setError(err.message);
        setLoading(false);
      }
    }

    return html`<div>
      <h1>Crea una contraseña nueva</h1>
      <p className="auth-sub">Al guardarla se cerrarán las sesiones abiertas de tu cuenta.</p>
      ${error ? html`<div className="callout callout--danger mb-16" role="alert">
        <${Icon} name="alert" size=${18} /><div>${error}</div>
      </div>` : null}
      <form className="auth-form" onSubmit=${submit} noValidate>
        <${Field} label="Contraseña nueva" htmlFor="reset-password" required hint="Mínimo 8 caracteres, con letras y números.">
          <${PasswordInput} id="reset-password" autoComplete="new-password" value=${password} onChange=${setPassword} />
        <//>
        <${Field} label="Confirmar contraseña" htmlFor="reset-confirm" required>
          <${PasswordInput} id="reset-confirm" autoComplete="new-password" value=${confirm} onChange=${setConfirm} />
        <//>
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled=${loading}>
          ${loading ? 'Guardando…' : 'Guardar contraseña'}
        </button>
        <button type="button" className="btn--link auth-help-link" onClick=${function () { B.store.clearResetToken(); }}>
          Volver a iniciar sesión
        </button>
      </form>
    </div>`;
  }

  // Primera ejecución: no hay cuentas y se crea la administradora.
  function SetupPanel() {
    const app = useApp();
    const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', setupToken: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const tokenRequired = B.store.publicInfo().setupTokenRequired;

    function update(key, value) {
      setForm(function (current) { return Object.assign({}, current, { [key]: value }); });
    }

    async function submit(event) {
      event.preventDefault();
      if (loading) return;
      setError('');
      if (form.password !== form.confirm) {
        setError('Las contraseñas no coinciden.');
        return;
      }
      setLoading(true);
      try {
        await B.services.createFirstAdmin({
          name: form.name, email: form.email, password: form.password, setupToken: form.setupToken
        });
        app.notify('Cuenta administradora creada.', 'success');
        app.navigate('admin');
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    return html`<div>
      <h1>Configuración inicial</h1>
      <p className="auth-sub">El sistema aún no tiene cuentas. Crea la cuenta de la persona responsable de la biblioteca; después podrá registrar el acervo y dar de alta a más personal.</p>
      ${error ? html`<div className="callout callout--danger mb-16" role="alert">
        <${Icon} name="alert" size=${18} /><div>${error}</div>
      </div>` : null}
      <form className="auth-form" onSubmit=${submit} noValidate>
        ${tokenRequired ? html`<${Field} label="Código de instalación" htmlFor="setup-token" required
          hint="Lo define quien administra el servidor.">
          <${PasswordInput} id="setup-token" autoComplete="off" value=${form.setupToken}
            onChange=${function (value) { update('setupToken', value); }} />
        <//>` : null}
        <${Field} label="Nombre completo" htmlFor="setup-name" required>
          <input id="setup-name" className="input" autoComplete="name" maxLength="90" value=${form.name}
            onChange=${function (e) { update('name', e.target.value); }} />
        <//>
        <${Field} label="Correo electrónico" htmlFor="setup-email" required>
          <input id="setup-email" className="input" type="email" autoComplete="email" maxLength="120" value=${form.email}
            onChange=${function (e) { update('email', e.target.value); }} />
        <//>
        <${Field} label="Contraseña" htmlFor="setup-password" required hint="Mínimo 8 caracteres, con letras y números.">
          <${PasswordInput} id="setup-password" autoComplete="new-password" value=${form.password}
            onChange=${function (value) { update('password', value); }} />
        <//>
        <${Field} label="Confirmar contraseña" htmlFor="setup-confirm" required>
          <${PasswordInput} id="setup-confirm" autoComplete="new-password" value=${form.confirm}
            onChange=${function (value) { update('confirm', value); }} />
        <//>
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled=${loading}>
          ${loading ? 'Creando cuenta…' : 'Crear cuenta administradora'}
        </button>
      </form>
    </div>`;
  }

  function AuthScreen() {
    const state = B.ui.useDb();
    const [mode, setMode] = useState('login');
    const setup = !!state.db && B.services.needsSetup();
    const resetToken = B.store.resetToken();
    const settings = (state.db && state.db.settings) || {};

    return html`<div className="auth">
      <section className="auth-visual">
        <div className="auth-brand">
          <span className="brand-mark"><${Icon} name="bookOpen" size=${22} /></span>
          <div>
            <div className="brand-name">${settings.libraryName || 'Biblioteca'}</div>
            <div className="brand-sub">${settings.institutionName || ''}</div>
          </div>
        </div>

        <div className="auth-quote">
          <h2>Pide tu libro hoy y recógelo en el mostrador.</h2>
          <p>Consulta el acervo, aparta un ejemplar y sigue tus fechas de devolución desde cualquier dispositivo.</p>
          <ul className="auth-points">
            <li className="auth-point"><${Icon} name="calendar" size=${17} /><span>Tú eliges el día de recogida y el de devolución. El préstamo dura como máximo ${settings.loanDays || 30} días.</span></li>
            <li className="auth-point"><${Icon} name="bell" size=${17} /><span>Te avisamos cuando tu solicitud se autoriza y antes de que venza el plazo.</span></li>
            <li className="auth-point"><${Icon} name="alert" size=${17} /><span>Un préstamo vencido genera hasta ${settings.warningLimit || 3} avisos. Al último, la cuenta se suspende.</span></li>
          </ul>
        </div>

        <div className="slip" aria-hidden="true">
          <div className="slip-head"><span>Fecha de devolución</span><span>Folio</span></div>
          ${[[-34, 'SOL-0412'], [-9, 'SOL-0447'], [21, 'SOL-0468']].map(function (row, index) {
            return html`<div key=${index} className=${'slip-row' + (index === 2 ? ' is-current' : '')}>
              <span>${H.formatDate(H.addDays(H.todayISO(), row[0]))}</span><span>${row[1]}</span>
            </div>`;
          })}
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          ${resetToken
            ? html`<${ResetPanel} token=${resetToken} />`
            : setup
            ? html`<${SetupPanel} />`
            : mode === 'login'
              ? html`<${LoginPanel} onRegister=${function () { setMode('register'); }} />`
              : html`<${RegisterPanel} onLogin=${function () { setMode('login'); }} />`}
        </div>
      </section>
    </div>`;
  }

  B.ui.AuthScreen = AuthScreen;
})(window);
