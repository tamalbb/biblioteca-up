/* Punto de entrada de la aplicación. Carga los datos desde el servidor y monta
   la interfaz según la sesión. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const React = global.React;
  const ReactDOM = global.ReactDOM;
  const html = B.ui.html;
  const { useState, useEffect, useCallback, useMemo } = React;
  const { AppContext, ToastHost, AuthScreen, AppShell } = B.ui;

  function readHash() {
    const raw = String(global.location.hash || '');
    return raw.replace(/^#\/?/, '').split('?')[0].trim();
  }

  function defaultRoute(user) {
    if (!user) return '';
    return user.role === 'admin' ? 'admin' : 'inicio';
  }

  function normalizeRoute(route, user) {
    if (!user) return route;
    // El servidor no permite operar hasta cambiar una contraseña temporal.
    if (user.mustChangePassword) return 'perfil';
    if (user.role === 'admin') {
      if (B.ui.AdminRoutes.indexOf(route) >= 0 || B.ui.SharedRoutes.indexOf(route) >= 0) return route;
      return 'admin';
    }
    if (B.ui.AdminRoutes.indexOf(route) >= 0) return 'inicio';
    if (B.ui.UserRoutes.indexOf(route) >= 0) return route;
    return 'inicio';
  }

  class ErrorBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { error: null };
    }
    static getDerivedStateFromError(error) {
      return { error: error };
    }
    componentDidCatch(error, info) {
      console.error('Error de interfaz:', error, info);
    }
    render() {
      if (this.state.error) {
        return html`<div className="auth">
          <section className="auth-visual">
            <div className="auth-brand">
              <span className="brand-mark"><${B.ui.Icon} name="alert" size=${22} /></span>
              <div>
                <div className="brand-name">Biblioteca Up</div>
                <div className="brand-sub">Sistema de préstamos</div>
              </div>
            </div>
            <div className="auth-quote">
              <h2>La pantalla no pudo mostrarse.</h2>
              <p>Los datos guardados no se modificaron. Vuelve a cargar la página para continuar.</p>
            </div>
            <div className="auth-visual-foot">Biblioteca Up</div>
          </section>
          <section className="auth-panel">
            <div className="auth-card">
              <h1>Algo salió mal</h1>
              <p className="auth-sub">Se produjo un error inesperado en la interfaz.</p>
              <div className="callout callout--danger mt-16">
                <${B.ui.Icon} name="alert" size=${18} />
                <div>${this.state.error.message || 'Error desconocido.'}</div>
              </div>
              <div className="row mt-24">
                <button type="button" className="btn btn--primary" onClick=${function () { global.location.reload(); }}>
                  Recargar la aplicación
                </button>
              </div>
            </div>
          </section>
        </div>`;
      }
      return this.props.children;
    }
  }

  function StorageNotice() {
    const message = B.store.lastError();
    if (!message) return null;
    return html`<div className="storage-alert" role="alert">
      <${B.ui.Icon} name="alert" size=${18} />
      <div>${message}</div>
    </div>`;
  }

  function App() {
    const state = B.ui.useDb();
    const db = state.db;
    const sessionUserId = state.sessionUserId;
    const user = useMemo(function () {
      if (!db || !sessionUserId) return null;
      return db.users.find(function (u) { return u.id === sessionUserId; }) || null;
    }, [db, sessionUserId]);

    const [rawRoute, setRawRoute] = useState(readHash);
    const [toasts, setToasts] = useState([]);

    const route = normalizeRoute(rawRoute || defaultRoute(user), user);

    useEffect(function () {
      function onHashChange() {
        setRawRoute(readHash());
      }
      global.addEventListener('hashchange', onHashChange);
      return function () { global.removeEventListener('hashchange', onHashChange); };
    }, []);

    const navigate = useCallback(function (nextRoute) {
      if (!nextRoute) return;
      const target = '#/' + nextRoute;
      if (global.location.hash === target) {
        setRawRoute(nextRoute);
        global.scrollTo(0, 0);
      } else {
        global.location.hash = target;
        setRawRoute(nextRoute);
      }
    }, []);

    const notify = useCallback(function (message, tone) {
      if (!message) return;
      const item = { id: 'toast_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), message: message, tone: tone || 'neutral' };
      setToasts(function (current) { return current.concat([item]).slice(-3); });
      global.setTimeout(function () {
        setToasts(function (current) { return current.filter(function (t) { return t.id !== item.id; }); });
      }, tone === 'error' ? 6500 : 4200);
    }, []);

    const leaveSession = useCallback(function (message) {
      B.ui.clearViewMemory();
      setRawRoute('');
      if (global.location.hash) global.location.hash = '';
      notify(message, 'neutral');
    }, [notify]);

    const logout = useCallback(function (message) {
      B.store.logout();
      leaveSession(typeof message === 'string' ? message : 'Sesión cerrada.');
    }, [leaveSession]);

    useEffect(function () {
      const notice = B.store.takeStartupNotice();
      if (notice) notify(notice.message, notice.tone);
    }, [notify]);

    useEffect(function () {
      return B.store.onSessionLost(function () {
        leaveSession('Tu sesión terminó. Inicia sesión de nuevo.');
      });
    }, [leaveSession]);

    // Redirección automática cuando cambia la sesión o el rol.
    useEffect(function () {
      if (!user) return;
      if (!rawRoute) {
        navigate(defaultRoute(user));
        return;
      }
      const normalized = normalizeRoute(rawRoute, user);
      if (normalized !== rawRoute) navigate(normalized);
    }, [user, rawRoute, navigate]);

    useEffect(function () {
      if (!user) {
        document.title = 'Biblioteca | Sistema de préstamos';
        return;
      }
      document.title = (B.ui.RouteTitles[route] || 'Biblioteca') + ' | ' + (db.settings.libraryName || 'Biblioteca');
    }, [route, user, db]);

    const appValue = useMemo(function () {
      return {
        user: user,
        db: db,
        settings: db ? db.settings : {},
        route: route,
        navigate: navigate,
        notify: notify,
        logout: logout
      };
    }, [user, db, route, navigate, notify, logout]);

    if (!user) {
      return html`<${AppContext.Provider} value=${appValue}>
        <${StorageNotice} />
        <${AuthScreen} />
        <${ToastHost} toasts=${toasts} />
      <//>`;
    }

    return html`<${AppContext.Provider} value=${appValue}>
      <${StorageNotice} />
      <${AppShell} />
      <${ToastHost} toasts=${toasts} />
    <//>`;
  }

  async function start() {
    try {
      await B.store.init();
    } catch (err) {
      const container = document.getElementById('app');
      if (container) {
        container.innerHTML = '';
        const box = document.createElement('div');
        box.className = 'auth-panel';
        box.style.minHeight = '100vh';
        const card = document.createElement('div');
        card.className = 'auth-card';
        const title = document.createElement('h1');
        title.textContent = 'No se pudo iniciar la aplicación';
        const text = document.createElement('p');
        text.className = 'auth-sub';
        text.textContent = err && err.message ? err.message : 'Revisa la configuración del navegador.';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn--primary mt-24';
        button.textContent = 'Recargar';
        button.addEventListener('click', function () { window.location.reload(); });
        card.appendChild(title);
        card.appendChild(text);
        card.appendChild(button);
        box.appendChild(card);
        container.appendChild(box);
      }
      return;
    }

    B.store.startSync();
    const container = document.getElementById('app');
    ReactDOM.createRoot(container).render(html`<${ErrorBoundary}><${App} /><//>`);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window);
