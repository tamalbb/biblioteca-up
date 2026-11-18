/* Estructura de navegación de la aplicación: barra lateral en escritorio,
   cajón lateral en tablet y navegación inferior en móvil. También contiene
   la ruta de inicio del usuario y el control de acceso por rol. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const React = global.React;
  const html = B.ui.html;
  const { useState, useEffect, useMemo } = React;
  const { Icon, Avatar, BookCover, PageHead, Empty, StatusBadge, Stat, useApp, useDb } = B.ui;

  const USER_ROUTES = ['inicio', 'catalogo', 'prestamos', 'notificaciones', 'perfil'];
  const ADMIN_ROUTES = ['admin', 'admin-solicitudes', 'admin-libros', 'admin-usuarios', 'admin-reportes', 'admin-historial', 'admin-ajustes'];
  // Secciones comunes que también usa el personal administrativo.
  const SHARED_ROUTES = ['catalogo', 'notificaciones', 'perfil'];

  const TITLES = {
    inicio: 'Inicio',
    catalogo: 'Catálogo',
    prestamos: 'Mis préstamos',
    notificaciones: 'Notificaciones',
    perfil: 'Mi perfil',
    admin: 'Panel general',
    'admin-solicitudes': 'Préstamos',
    'admin-libros': 'Libros',
    'admin-usuarios': 'Usuarios',
    'admin-reportes': 'Reportes',
    'admin-historial': 'Historial',
    'admin-ajustes': 'Configuración'
  };

  function userNav(counts) {
    return [
      {
        label: 'Lectura',
        items: [
          { route: 'inicio', label: 'Inicio', icon: 'home' },
          { route: 'catalogo', label: 'Catálogo', icon: 'bookOpen' },
          { route: 'prestamos', label: 'Mis préstamos', icon: 'bookMarked', count: counts.activeLoans }
        ]
      },
      {
        label: 'Cuenta',
        items: [
          { route: 'notificaciones', label: 'Notificaciones', icon: 'bell', count: counts.unread },
          { route: 'perfil', label: 'Mi perfil', icon: 'user' }
        ]
      }
    ];
  }

  function adminNav(counts) {
    return [
      {
        label: 'Circulación',
        items: [
          { route: 'admin', label: 'Panel general', icon: 'dashboard' },
          { route: 'admin-solicitudes', label: 'Préstamos', icon: 'clipboard', count: counts.pendingLoans },
          { route: 'admin-usuarios', label: 'Usuarios', icon: 'users', count: counts.pendingUsers }
        ]
      },
      {
        label: 'Acervo',
        items: [
          { route: 'admin-libros', label: 'Libros', icon: 'bookOpen' },
          { route: 'catalogo', label: 'Catálogo público', icon: 'library' }
        ]
      },
      {
        label: 'Control',
        items: [
          { route: 'admin-reportes', label: 'Reportes', icon: 'chart' },
          { route: 'admin-historial', label: 'Historial', icon: 'history' },
          { route: 'admin-ajustes', label: 'Configuración', icon: 'settings' }
        ]
      },
      {
        label: 'Cuenta',
        items: [
          { route: 'notificaciones', label: 'Notificaciones', icon: 'bell', count: counts.unread },
          { route: 'perfil', label: 'Mi perfil', icon: 'user' }
        ]
      }
    ];
  }

  // Contadores de la navegación, calculados una sola vez por pintado.
  function useNavCounts() {
    const app = useApp();
    const state = useDb();
    return useMemo(function () {
      const isAdmin = app.user.role === 'admin';
      const stats = isAdmin ? B.services.globalStats() : null;
      return {
        pendingLoans: isAdmin ? stats.pendingLoans : 0,
        pendingUsers: isAdmin ? stats.pendingUsers : 0,
        unread: B.services.unreadCount(app.user.id),
        activeLoans: isAdmin ? 0 : B.services.userSummary(app.user.id).current.length
      };
    }, [state, app.user]);
  }

  function bottomNav(user, counts) {
    if (user.role === 'admin') {
      return [
        { route: 'admin', label: 'Panel', icon: 'dashboard' },
        { route: 'admin-solicitudes', label: 'Préstamos', icon: 'clipboard', count: counts.pendingLoans },
        { route: 'admin-libros', label: 'Libros', icon: 'bookOpen' },
        { route: 'admin-usuarios', label: 'Usuarios', icon: 'users', count: counts.pendingUsers },
        { route: 'notificaciones', label: 'Avisos', icon: 'bell', count: counts.unread }
      ];
    }
    return [
      { route: 'inicio', label: 'Inicio', icon: 'home' },
      { route: 'catalogo', label: 'Catálogo', icon: 'bookOpen' },
      { route: 'prestamos', label: 'Préstamos', icon: 'bookMarked', count: counts.activeLoans },
      { route: 'notificaciones', label: 'Avisos', icon: 'bell', count: counts.unread },
      { route: 'perfil', label: 'Perfil', icon: 'user' }
    ];
  }

  function NavGroup(props) {
    const app = useApp();
    return html`<div>
      ${props.group.label ? html`<div className="nav-group-label">${props.group.label}</div>` : null}
      ${props.group.items.map(function (item) {
        return html`<button key=${item.route} type="button"
          className=${'nav-link' + (app.route === item.route ? ' is-active' : '')}
          onClick=${function () { app.navigate(item.route); props.onNavigate && props.onNavigate(); }}
          aria-current=${app.route === item.route ? 'page' : null}>
          <${Icon} name=${item.icon} size=${17} strokeWidth=${1.7} />
          <span>${item.label}</span>
          ${item.count ? html`<span className="nav-count">${item.count > 99 ? '99+' : item.count}</span>` : null}
        </button>`;
      })}
    </div>`;
  }

  function SidebarContent(props) {
    const app = useApp();
    const user = app.user;
    const nav = user.role === 'admin' ? adminNav(props.counts) : userNav(props.counts);
    return html`<div className="sidebar-nav">
      ${nav.map(function (group, index) {
        return html`<${NavGroup} key=${index} group=${group} onNavigate=${props.onNavigate} />`;
      })}
    </div>`;
  }

  function UserFooter(props) {
    const app = useApp();
    const user = app.user;
    return html`<div className="sidebar-foot">
      <div className="sidebar-user">
        <${Avatar} user=${user} size="sm" />
        <div style=${{ minWidth: 0 }}>
          <div className="sidebar-user-name">${user.name}</div>
          <div className="sidebar-user-role">${user.role === 'admin' ? 'Administración' : B.data.USER_TYPES[user.type].short}</div>
        </div>
      </div>
      <button type="button" className="sidebar-logout" onClick=${function () { if (props.onNavigate) props.onNavigate(); app.logout(); }}>
        <${Icon} name="logout" size=${15} /> Cerrar sesión
      </button>
    </div>`;
  }

  function Brand(props) {
    const app = useApp();
    return html`<div className="brand">
      <span className="brand-mark"><${Icon} name="bookOpen" size=${20} /></span>
      <div className="grow">
        <div className="brand-name">${app.settings.libraryName || 'Biblioteca'}</div>
        <div className="brand-sub">${app.settings.institutionName || 'Sistema de préstamos'}</div>
      </div>
      ${props.children || null}
    </div>`;
  }

  function Sidebar(props) {
    return html`<aside className="sidebar">
      <${Brand} />
      <nav aria-label="Secciones"><${SidebarContent} counts=${props.counts} /></nav>
      <${UserFooter} />
    </aside>`;
  }

  function Drawer(props) {
    return html`<div className="drawer-backdrop" role="presentation"
      onClick=${function (event) { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Menú de navegación">
        <${Brand}>
          <button type="button" className="icon-btn icon-btn--light" onClick=${props.onClose} aria-label="Cerrar menú">
            <${Icon} name="close" size=${20} />
          </button>
        <//>
        <${SidebarContent} counts=${props.counts} onNavigate=${props.onClose} />
        <${UserFooter} onNavigate=${props.onClose} />
      </div>
    </div>`;
  }

  function Topbar(props) {
    const app = useApp();
    const unread = props.counts.unread;
    return html`<header className="topbar">
      <button type="button" className="icon-btn" onClick=${props.onMenu} aria-label="Abrir menú">
        <${Icon} name="menu" size=${21} />
      </button>
      <div className="topbar-title">${TITLES[app.route] || 'Biblioteca'}</div>
      <button type="button" className="icon-btn bell-wrap" onClick=${function () { app.navigate('notificaciones'); }}
        aria-label=${'Notificaciones' + (unread ? ', ' + unread + ' sin leer' : '')}>
        <${Icon} name="bell" size=${20} />
        ${unread ? html`<span className="bell-dot">${unread > 9 ? '9+' : unread}</span>` : null}
      </button>
    </header>`;
  }

  function BottomNav(props) {
    const app = useApp();
    const counts = props.counts;
    const items = bottomNav(app.user, counts);
    return html`<nav className="bottom-nav" aria-label="Navegación principal">
      ${items.map(function (item) {
        const active = app.route === item.route;
        return html`<button key=${item.route} type="button"
          className=${'bottom-link' + (active ? ' is-active' : '')}
          onClick=${function () { app.navigate(item.route); }}
          aria-current=${active ? 'page' : null}>
          <span style=${{ position: 'relative' }}>
            <${Icon} name=${item.icon} size=${20} strokeWidth=${active ? 2.2 : 1.7} />
            ${item.count ? html`<span className="bell-dot bell-dot--nav">${item.count > 9 ? '9+' : item.count}</span>` : null}
          </span>
          <span>${item.label}</span>
        </button>`;
      })}
    </nav>`;
  }

  function Alerts() {
    const app = useApp();
    const user = app.user;
    const summary = B.services.userSummary(user.id);
    const alerts = [];

    if (user.mustChangePassword) {
      alerts.push({
        tone: 'warn', icon: 'key', title: 'Tu contraseña es temporal',
        text: 'La asignó la biblioteca. Cámbiala desde tu perfil.',
        action: { label: 'Cambiar contraseña', route: 'perfil' }
      });
    }
    if (user.status === 'pendiente') {
      alerts.push({
        tone: 'warn', icon: 'clock', title: 'Cuenta pendiente de validación',
        text: 'La biblioteca debe verificar tu matrícula. Te avisaremos por notificaciones cuando esté activa.'
      });
    }
    if (user.status === 'rechazado') {
      alerts.push({
        tone: 'danger', icon: 'xCircle', title: 'Registro rechazado',
        text: user.rejectionReason || 'Acude a la biblioteca para revisar tu caso.'
      });
    }
    if (user.status === 'suspendido') {
      alerts.push({
        tone: 'danger', icon: 'ban', title: 'Cuenta suspendida',
        text: (user.suspension ? user.suspension.reason + '. ' + (user.suspension.note || '') : 'Acude a la biblioteca para revisar tu caso.')
      });
    }
    const overdue = summary.current.filter(function (l) { return l.status === 'vencido'; });
    if (overdue.length) {
      alerts.push({
        tone: 'danger', icon: 'alert', title: overdue.length === 1 ? 'Tienes un préstamo vencido' : 'Tienes ' + overdue.length + ' préstamos vencidos',
        text: 'Devuelve el material cuanto antes. Los retrasos generan advertencias y reducen tu límite de préstamo.'
      });
    }
    const ready = summary.current.filter(function (l) { return l.status === 'listo'; });
    if (ready.length) {
      alerts.push({
        tone: 'success', icon: 'checkCircle', title: 'Tienes un libro listo para recoger',
        text: 'Acude a la biblioteca con tu identificación.' + (Number(app.settings.holdDays) > 0
          ? ' Se aparta durante ' + app.settings.holdDays + ' ' + H.plural(Number(app.settings.holdDays), 'día', 'días') + '; después se libera.'
          : '')
      });
    }
    const dueSoon = summary.current.filter(function (l) {
      return l.status === 'entregado' &&
        H.daysBetween(H.todayISO(), l.dueDate) <= app.settings.dueSoonDays &&
        l.dueDate >= H.todayISO();
    });
    if (dueSoon.length) {
      alerts.push({
        tone: 'warn', icon: 'clock', title: 'Devolución próxima',
        text: dueSoon.length === 1
          ? 'Un libro debe devolverse en los próximos días. Revisa la fecha comprometida.'
          : dueSoon.length + ' libros deben devolverse en los próximos días.'
      });
    }

    if (!alerts.length) return null;
    return html`<div className="stack-sm mb-16">
      ${alerts.map(function (alert, index) {
        return html`<div key=${index} className=${'callout callout--' + alert.tone}>
          <${Icon} name=${alert.icon} size=${19} />
          <div className="grow"><strong>${alert.title}</strong>${alert.text}</div>
          ${alert.action ? html`<button type="button" className="btn btn--secondary btn--sm"
            onClick=${function () { app.navigate(alert.action.route); }}>${alert.action.label}</button>` : null}
        </div>`;
      })}
    </div>`;
  }

  function UserHome() {
    const app = useApp();
    const state = useDb();
    const db = state.db;
    const user = app.user;
    const summary = B.services.userSummary(user.id);
    const limit = summary.limit;
    const recommendations = useMemo(function () {
      if (user.role === 'admin') return [];
      return B.services.recommendations(user.id, 3);
    }, [state, user]);
    const [detail, setDetail] = useState(null);
    const [requestBook, setRequestBook] = useState(null);
    const firstName = user.name.split(' ')[0];
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
    const nextDue = summary.current
      .filter(function (l) { return ['entregado', 'vencido'].indexOf(l.status) >= 0; })
      .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; })[0];

    return html`<div>
      <${PageHead} title=${greeting + ', ' + firstName}
        description="Tus préstamos, tu límite disponible y lecturas que podrían interesarte."
        actions=${html`<button type="button" className="btn btn--primary" onClick=${function () { app.navigate('catalogo'); }}>
          <${Icon} name="search" size=${16} /> Buscar un libro
        </button>`} />

      <${Alerts} />

      <div className="stat-grid">
        <${Stat} icon="bookMarked" tone="blue" value=${summary.current.length} label="Préstamos y solicitudes en curso"
          onClick=${function () { app.navigate('prestamos'); }} />
        <${Stat} icon="bookOpen" tone="neutral" value=${limit.availableSlots} label=${'Lugares libres de ' + limit.limit} />
        <${Stat} icon="checkCircle" tone="green" value=${summary.onTime} label="Devoluciones a tiempo" />
        <${Stat} icon="alert" tone=${summary.warnings.length ? 'amber' : 'neutral'}
          value=${summary.warnings.length + ' de ' + app.settings.warningLimit} label="Advertencias vigentes" />
      </div>

      <div className="dash-grid mt-24">
        <div className="stack">
          <div className="panel">
            <div className="panel-head">
              <h2>Próxima devolución</h2>
              <button type="button" className="btn btn--ghost btn--sm" onClick=${function () { app.navigate('prestamos'); }}>Ver todos</button>
            </div>
            <div className="panel-body">
              ${!nextDue
                ? html`<div className="row between wrap">
                    <div>
                      <p className="small" style=${{ marginBottom: '4px' }}>No tienes ejemplares pendientes de devolución.</p>
                      <p className="tiny muted">Explora el catálogo y solicita una lectura.</p>
                    </div>
                    <button type="button" className="btn btn--secondary btn--sm" onClick=${function () { app.navigate('catalogo'); }}>Ver catálogo</button>
                  </div>`
                : html`<div>
                    ${(() => {
                      const book = db.books.find(function (b) { return b.id === nextDue.bookId; });
                      const days = H.daysBetween(H.todayISO(), nextDue.dueDate);
                      return html`<div className="loan-card" style=${{ border: 0, padding: 0 }}>
                        <${BookCover} book=${book || { title: 'Libro' }} small=${true} />
                        <div className="loan-main">
                          <div className="loan-title">${book ? book.title : 'Libro'}</div>
                          <div className="loan-sub">${book ? book.author + ', folio ' : 'Folio '}${nextDue.code}</div>
                          <div className="loan-dates">
                            <div className="loan-date"><b>Devolución</b>${H.formatDate(nextDue.dueDate)}</div>
                            <div className="loan-date"><b>Estado</b><${StatusBadge} status=${nextDue.status} /></div>
                          </div>
                        </div>
                        <div className="loan-side">
                          ${days < 0
                            ? html`<span className="loan-late">${Math.abs(days)} ${H.plural(Math.abs(days), 'día', 'días')} de retraso</span>`
                            : days === 0
                              ? html`<span className="loan-late">Vence hoy</span>`
                              : html`<span className="small muted">${days} ${H.plural(days, 'día', 'días')} restantes</span>`}
                        </div>
                      </div>`;
                    })()}
                  </div>`}
            </div>
          </div>

          ${recommendations.length ? html`<div className="panel">
            <div className="panel-head">
              <h2>Recomendados para ti</h2>
            </div>
            <div className="panel-body">
              <div className="rec-grid">
                ${recommendations.map(function (item) {
                  return html`<button key=${item.book.id} type="button" className="rec-card"
                    onClick=${function () { setDetail(item.book); }}>
                    <${BookCover} book=${item.book} small=${true} />
                    <span className="rec-info">
                      <span className="book-title">${item.book.title}</span>
                      <span className="book-author">${item.book.author}</span>
                      <span className="rec-reason">${item.reason}</span>
                    </span>
                  </button>`;
                })}
              </div>
            </div>
          </div>` : null}
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><h2>Tu límite</h2></div>
            <div className="panel-body">
              <div className="row between wrap mb-8">
                <span className="small muted">Libros en uso</span>
                <span className="strong">${limit.used} de ${limit.limit}</span>
              </div>
              <div className="progress"><span style=${{ width: Math.min(100, (limit.used / Math.max(1, limit.limit)) * 100) + '%' }}></span></div>
              <div className="detail-grid mt-16">
                <div><div className="detail-label">Nivel base</div><div className="detail-value">${limit.baseLimit} libros</div></div>
                <div><div className="detail-label">Devoluciones puntuales</div><div className="detail-value">${limit.onTimeReturns}</div></div>
              </div>
              <p className="tiny muted mt-12">
                Tu límite crece con cada devolución a tiempo. Los retrasos y las advertencias vigentes lo reducen.
              </p>
              ${limit.penalty > 0 ? html`<div className="callout callout--warn mt-12">
                <${Icon} name="info" size=${17} />
                <div>Tu límite está reducido temporalmente. Regulariza tus préstamos para recuperarlo.</div>
              </div>` : null}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><h2>Datos de tu cuenta</h2></div>
            <div className="panel-body">
              <dl className="kv-list" style=${{ marginTop: 0 }}>
                <div className="kv"><dt>Tipo</dt><dd>${B.data.USER_TYPES[user.type].short}</dd></div>
                <div className="kv"><dt>Matrícula</dt><dd>${user.matricula || 'No aplica'}</dd></div>
                <div className="kv"><dt>Estado</dt><dd><${StatusBadge} kind="user" status=${user.status} /></dd></div>
                <div className="kv"><dt>Correo</dt><dd style=${{ maxWidth: '60%' }}>${user.email}</dd></div>
              </dl>
              <button type="button" className="btn btn--secondary btn--sm btn--block mt-16"
                onClick=${function () { app.navigate('perfil'); }}>Editar mi perfil</button>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><h2>Avisos recientes</h2></div>
            <div className="panel-body" style=${{ paddingTop: '8px', paddingBottom: '8px' }}>
              ${(() => {
                const latest = B.services.notificationsFor(user.id).slice(0, 3);
                if (!latest.length) return html`<p className="small muted">Sin avisos por ahora.</p>`;
                return latest.map(function (note) {
                  return html`<button key=${note.id} type="button" className="notif-item notif-item--plain"
                    onClick=${function () {
                      if (!note.read) B.services.markNotificationRead(user.id, note.id);
                      app.navigate('notificaciones');
                    }}>
                    <span className="grow">
                      <span className="notif-title">${note.title}</span>
                      <span className="notif-time" style=${{ display: 'block' }}>${H.relativeTime(note.createdAt)}</span>
                    </span>
                    ${note.read ? null : html`<span className="notif-unread-dot"></span>`}
                  </button>`;
                });
              })()}
            </div>
          </div>
        </div>
      </div>

      <${B.ui.BookDetailModal} book=${detail} onClose=${function () { setDetail(null); }}
        onRequest=${function (book) { setDetail(null); setRequestBook(book); }} />
      ${requestBook ? html`<${B.ui.RequestLoanModal} book=${requestBook}
        onClose=${function () { setRequestBook(null); }} />` : null}
    </div>`;
  }

  function NotFound(props) {
    const app = useApp();
    return html`<div>
      <${PageHead} title="No encontramos esta sección" />
      <${Empty} icon="search" title="Esta dirección no existe"
        message="La dirección que escribiste no corresponde a una sección del sistema."
        action=${html`<button type="button" className="btn btn--primary"
          onClick=${function () { app.navigate(app.user.role === 'admin' ? 'admin' : 'inicio'); }}>Volver al inicio</button>`} />
    </div>`;
  }

  function EmailNotice() {
    const app = useApp();
    const [sending, setSending] = useState(false);
    if (app.user.emailVerified !== false) return null;

    async function resend() {
      setSending(true);
      try {
        await B.store.resendVerification();
        app.notify('Si pasó más de un minuto desde el último envío, te mandamos un enlace nuevo.', 'success');
      } catch (err) {
        app.notify(err.message, 'error');
      } finally {
        setSending(false);
      }
    }

    return html`<div className="callout callout--warn mb-16" role="status">
      <${Icon} name="mail" size=${19} />
      <div className="grow">
        <strong>Confirma tu correo</strong>
        Enviamos un enlace a ${app.user.email}. Lo necesitas para solicitar préstamos. Si el correo es incorrecto, corrígelo en tu perfil.
      </div>
      <button type="button" className="btn btn--secondary btn--sm" disabled=${sending} onClick=${resend}>
        ${sending ? 'Enviando…' : 'Reenviar enlace'}
      </button>
    </div>`;
  }

  // app.js ya normalizó la ruta según el rol; aquí solo se elige la vista.
  function Router() {
    const app = useApp();
    switch (app.route) {
      case 'inicio': return html`<${UserHome} />`;
      case 'catalogo': return html`<${B.ui.CatalogView} />`;
      case 'prestamos': return html`<${B.ui.LoansView} />`;
      case 'notificaciones': return html`<${B.ui.NotificationsView} />`;
      case 'perfil': return html`<${B.ui.ProfileView} />`;
      case 'admin': return html`<${B.ui.AdminDashboard} />`;
      case 'admin-solicitudes': return html`<${B.ui.AdminRequests} />`;
      case 'admin-libros': return html`<${B.ui.AdminBooks} />`;
      case 'admin-usuarios': return html`<${B.ui.AdminUsers} />`;
      case 'admin-reportes': return html`<${B.ui.AdminReports} />`;
      case 'admin-historial': return html`<${B.ui.AdminHistory} />`;
      case 'admin-ajustes': return html`<${B.ui.AdminSettings} />`;
      default: return html`<${NotFound} />`;
    }
  }

  function AppShell() {
    const app = useApp();
    const [drawer, setDrawer] = useState(false);

    useEffect(function () {
      function onKey(event) {
        if (event.key === 'Escape') setDrawer(false);
      }
      document.addEventListener('keydown', onKey);
      return function () { document.removeEventListener('keydown', onKey); };
    }, []);

    const counts = useNavCounts();
    useEffect(function () {
      window.scrollTo(0, 0);
    }, [app.route]);

    return html`<div className="shell">
      <a className="skip-link" href="#contenido" onClick=${function (event) {
        event.preventDefault();
        const main = document.getElementById('contenido');
        if (main) main.focus();
      }}>Saltar al contenido</a>
      <${Sidebar} counts=${counts} />
      <div className="shell-main">
        <${Topbar} counts=${counts} onMenu=${function () { setDrawer(true); }} />
        <main className="content" id="contenido" tabIndex="-1">
          <${EmailNotice} />
          <${Router} key=${app.route} />
        </main>
      </div>
      <${BottomNav} counts=${counts} />
      ${drawer ? html`<${Drawer} counts=${counts} onClose=${function () { setDrawer(false); }} />` : null}
    </div>`;
  }

  Object.assign(B.ui, {
    AppShell: AppShell,
    UserHome: UserHome,
    RouteTitles: TITLES,
    UserRoutes: USER_ROUTES,
    AdminRoutes: ADMIN_ROUTES,
    SharedRoutes: SHARED_ROUTES
  });
})(window);
