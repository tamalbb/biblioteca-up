/* Componentes base de la interfaz: iconos, cubiertas, tablas, modales y
   elementos compartidos por todas las vistas. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const H = B.helpers;
  const React = global.React;
  const html = global.htm.bind(React.createElement);
  const { useState, useEffect, useRef, useMemo, useCallback, useContext } = React;

  const ICONS = {
    book: html`<g><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></g>`,
    bookOpen: html`<g><path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/></g>`,
    bookMarked: html`<g><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 2v8l3-2 3 2V2"/></g>`,
    library: html`<g><path d="m4 7 8-4 8 4"/><path d="M5 7v13M9 7v13M15 7v13M19 7v13"/><path d="M3 20h18"/></g>`,
    user: html`<g><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></g>`,
    users: html`<g><path d="M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9.5" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></g>`,
    search: html`<g><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></g>`,
    menu: html`<g><path d="M4 6h16M4 12h16M4 18h16"/></g>`,
    close: html`<g><path d="M18 6 6 18M6 6l12 12"/></g>`,
    mail: html`<g><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></g>`,
    lock: html`<g><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></g>`,
    eye: html`<g><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></g>`,
    eyeOff: html`<g><path d="M9.9 4.24A9.8 9.8 0 0 1 12 4c6.5 0 10 7 10 7a18 18 0 0 1-2.3 3.2"/><path d="M6.6 6.6A18.6 18.6 0 0 0 2 11s3.5 7 10 7a9.8 9.8 0 0 0 4.4-1"/><path d="m2 2 20 20"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></g>`,
    logout: html`<g><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></g>`,
    home: html`<g><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></g>`,
    dashboard: html`<g><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></g>`,
    list: html`<g><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></g>`,
    bell: html`<g><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></g>`,
    calendar: html`<g><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></g>`,
    clock: html`<g><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></g>`,
    alert: html`<g><path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"/><path d="M12 9v4M12 17h.01"/></g>`,
    check: html`<g><path d="m20 6-11 11-5-5"/></g>`,
    checkCircle: html`<g><circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/></g>`,
    xCircle: html`<g><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/></g>`,
    info: html`<g><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></g>`,
    plus: html`<g><path d="M12 5v14M5 12h14"/></g>`,
    edit: html`<g><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></g>`,
    trash: html`<g><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/></g>`,
    archive: html`<g><rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></g>`,
    arrowRight: html`<g><path d="M5 12h14M13 6l6 6-6 6"/></g>`,
    arrowLeft: html`<g><path d="M19 12H5M11 18l-6-6 6-6"/></g>`,
    download: html`<g><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></g>`,
    upload: html`<g><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 8 5-5 5 5"/><path d="M12 3v12"/></g>`,
    camera: html`<g><path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/></g>`,
    filter: html`<g><path d="M3 5h18l-7 8v6l-4 2v-8z"/></g>`,
    refresh: html`<g><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></g>`,
    shield: html`<g><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></g>`,
    ban: html`<g><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></g>`,
    unlock: html`<g><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></g>`,
    message: html`<g><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></g>`,
    settings: html`<g><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></g>`,
    history: html`<g><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></g>`,
    clipboard: html`<g><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6M9 16h4"/></g>`,
    idCard: html`<g><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c.5-1.5 1.6-2 3-2s2.5.5 3 2M14 10h5M14 14h5"/></g>`,
    building: html`<g><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/></g>`,
    phone: html`<g><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z"/></g>`,
    pin: html`<g><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></g>`,
    star: html`<g><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></g>`,
    help: html`<g><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.6-1.5 1.1-1.5 2.3M12 17h.01"/></g>`,
    external: html`<g><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></g>`,
    undo: html`<g><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></g>`,
    dots: html`<g><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></g>`,
    key: html`<g><circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M16 7l3 3M14 9l2 2"/></g>`,
    chart: html`<g><path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-8"/></g>`,
    userPlus: html`<g><path d="M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></g>`,
    stamp: html`<g><path d="M5 21h14M6 17h12v-4H6z"/><path d="M9 13V8a3 3 0 1 1 6 0v5"/></g>`
  };

  function Icon(props) {
    const name = props.name || 'book';
    const size = props.size || 20;
    const strokeWidth = props.strokeWidth || 1.8;
    return html`<svg
      xmlns="http://www.w3.org/2000/svg"
      width=${size} height=${size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width=${strokeWidth}
      stroke-linecap="round" stroke-linejoin="round"
      className=${props.className || ''} aria-hidden="true"
    >${ICONS[name] || ICONS.info}</svg>`;
  }

  const AppContext = React.createContext(null);

  function useApp() {
    return useContext(AppContext);
  }

  function useDb() {
    return React.useSyncExternalStore(B.store.subscribe, B.store.getState, B.store.getState);
  }

  // Estado que se conserva al cambiar de sección (filtros, pestañas). Vive en
  // memoria durante la sesión y se descarta al cerrarla.
  const viewMemory = new Map();

  function usePersistentState(key, initial) {
    const [value, setValue] = useState(function () {
      return viewMemory.has(key) ? viewMemory.get(key) : initial;
    });
    const update = useCallback(function (next) {
      viewMemory.set(key, next);
      setValue(next);
    }, [key]);
    return [value, update];
  }

  function setViewMemory(key, value) {
    viewMemory.set(key, value);
  }

  function clearViewMemory() {
    viewMemory.clear();
  }

  function Avatar(props) {
    const user = props.user || {};
    const size = props.size || 'md';
    return html`<span className=${'avatar avatar--' + size}>
      ${user.photo
        ? html`<img src=${user.photo} alt=${'Fotografía de ' + (user.name || 'usuario')} />`
        : H.initials(user.name)}
    </span>`;
  }

  function BookCover(props) {
    const book = props.book || {};
    const theme = H.coverTheme(book);
    const classes = 'cover' + (props.small ? ' cover--sm' : '') + (props.className ? ' ' + props.className : '');
    if (book.cover) {
      return html`<div className=${classes} style=${{ background: theme.bg }}>
        <img className="cover-img" src=${book.cover} alt=${'Portada de ' + (book.title || 'libro')} loading="lazy" />
      </div>`;
    }
    // Sin imagen se dibuja una cubierta tipográfica. En tamaño pequeño solo
    // se muestran las iniciales del título para que el texto nunca se corte.
    if (props.small) {
      return html`<div className=${classes} style=${{ background: theme.bg, color: theme.ink }} aria-hidden="true">
        <span className="cover-band" style=${{ background: theme.line }}></span>
        <span className="cover-mono">${H.initials(book.title)}</span>
      </div>`;
    }
    return html`<div className=${classes} style=${{ background: theme.bg, color: theme.ink }}>
      <span className="cover-band" style=${{ background: theme.line }}></span>
      <div className="cover-inner">
        <div className="cover-title">${book.title || ''}</div>
        <div className="cover-author">${book.author || ''}</div>
      </div>
    </div>`;
  }

  const STATUS_TONES = {
    pendiente: 'amber', aprobado: 'blue', listo: 'green', entregado: 'blue',
    devuelto: 'neutral', vencido: 'red', rechazado: 'red', cancelado: 'neutral',
    extraviado: 'red'
  };

  const USER_STATUS_LABELS = {
    activo: 'Activa', suspendido: 'Suspendida', pendiente: 'Por validar', rechazado: 'Rechazada'
  };
  const USER_STATUS_TONES = { activo: 'green', suspendido: 'red', pendiente: 'amber', rechazado: 'red' };

  // `kind="user"` para el estado de una cuenta; por omisión, el de un préstamo.
  // Ambos comparten palabras («pendiente», «rechazado») con significados distintos.
  function StatusBadge(props) {
    const status = props.status;
    const isUser = props.kind === 'user';
    const label = props.label || (isUser ? USER_STATUS_LABELS[status] : B.services.STATUS[status]) || status;
    const tone = (isUser ? USER_STATUS_TONES[status] : STATUS_TONES[status]) || 'neutral';
    return html`<span className=${'badge badge--dot badge--' + tone}>${label}</span>`;
  }

  function Badge(props) {
    return html`<span className=${'badge badge--' + (props.tone || 'neutral')}>${props.children}</span>`;
  }

  function PageHead(props) {
    return html`<header className="page-head">
      <div>
        <h1>${props.title}</h1>
        ${props.description ? html`<p className="page-desc">${props.description}</p>` : null}
      </div>
      ${props.actions ? html`<div className="page-actions">${props.actions}</div>` : null}
    </header>`;
  }

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function Modal(props) {
    const open = !!props.open;
    const dialogRef = useRef(null);
    const closeRef = useRef(props.onClose);
    closeRef.current = props.onClose;

    useEffect(function () {
      if (!open) return undefined;
      const previousFocus = document.activeElement;
      const dialog = dialogRef.current;
      const focusables = function () {
        return dialog ? Array.prototype.slice.call(dialog.querySelectorAll(FOCUSABLE)) : [];
      };
      // El foco entra al primer campo del contenido (o al diálogo) y no sale
      // de la ventana mientras esté abierta.
      const body = dialog ? dialog.querySelector('.modal-body') : null;
      const first = body ? body.querySelector(FOCUSABLE) : null;
      if (first && /^(INPUT|SELECT|TEXTAREA)$/.test(first.tagName)) first.focus();
      else if (dialog) dialog.focus();

      const onKey = function (event) {
        if (event.key === 'Escape' && closeRef.current) {
          event.stopPropagation();
          closeRef.current();
          return;
        }
        if (event.key !== 'Tab') return;
        const items = focusables();
        if (!items.length) { event.preventDefault(); return; }
        const firstItem = items[0];
        const lastItem = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === firstItem || document.activeElement === dialog)) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && document.activeElement === lastItem) {
          event.preventDefault();
          firstItem.focus();
        }
      };
      document.addEventListener('keydown', onKey);
      const previous = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return function () {
        document.removeEventListener('keydown', onKey);
        document.body.style.overflow = previous;
        if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) previousFocus.focus();
      };
    }, [open]);

    if (!open) return null;
    const sizeClass = props.size === 'wide' ? ' modal--wide' : props.size === 'xl' ? ' modal--xl' : '';
    return html`<div className="modal-backdrop" role="presentation"
      onMouseDown=${function (event) { if (event.target === event.currentTarget && props.onClose) props.onClose(); }}>
      <div ref=${dialogRef} tabIndex="-1" className=${'modal' + sizeClass} role="dialog" aria-modal="true" aria-label=${props.title || 'Ventana'}>
        <div className="modal-head">
          <div className="grow">
            <h2>${props.title}</h2>
            ${props.subtitle ? html`<div className="modal-sub">${props.subtitle}</div>` : null}
          </div>
          ${props.onClose ? html`<button type="button" className="icon-btn" onClick=${props.onClose} aria-label="Cerrar">
            <${Icon} name="close" size=${20} />
          </button>` : null}
        </div>
        <div className="modal-body">${props.children}</div>
        ${props.footer ? html`<div className="modal-foot">${props.footer}</div>` : null}
      </div>
    </div>`;
  }

  function Empty(props) {
    return html`<div className="empty">
      <span className="empty-icon"><${Icon} name=${props.icon || 'bookOpen'} size=${24} strokeWidth=${1.6} /></span>
      <h3>${props.title || 'Sin registros'}</h3>
      ${props.message ? html`<p>${props.message}</p>` : null}
      ${props.action || null}
    </div>`;
  }

  function Field(props) {
    return html`<div className="field">
      ${props.label ? html`<label htmlFor=${props.htmlFor || props.id}>
        ${props.label}${props.required ? html`<span className="required"> *</span>` : null}
      </label>` : null}
      ${props.children}
      ${props.hint ? html`<div className="field-hint">${props.hint}</div>` : null}
      ${props.error ? html`<div className="field-error">${props.error}</div>` : null}
    </div>`;
  }

  function DataTable(props) {
    const columns = props.columns || [];
    const rows = props.rows || [];
    const pageSize = Math.max(1, Number(props.pageSize) || 25);
    const [visible, setVisible] = useState(pageSize);
    const shown = rows.slice(0, visible);
    return html`<${React.Fragment}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>${columns.map(function (col) {
              return html`<th key=${col.key} className=${col.headClass || ''}>${col.label}</th>`;
            })}</tr>
          </thead>
          <tbody>
            ${shown.map(function (row) {
              return html`<tr key=${props.rowKey ? props.rowKey(row) : row.id}>
                ${columns.map(function (col) {
                  return html`<td key=${col.key} data-label=${col.label || ''} className=${col.className || ''}>
                    ${col.render ? col.render(row) : row[col.key]}
                  </td>`;
                })}
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      ${rows.length > visible ? html`<div className="panel-foot">
        <span className="small muted">Mostrando ${shown.length} de ${rows.length} registros.</span>
        <button type="button" className="btn btn--secondary btn--sm"
          onClick=${function () { setVisible(visible + pageSize); }}>Mostrar más</button>
      </div>` : null}
    <//>`;
  }

  function ToastHost(props) {
    const toasts = props.toasts || [];
    if (!toasts.length) return null;
    return html`<div className="toast-stack" aria-live="polite">
      ${toasts.map(function (item) {
        return html`<div key=${item.id} role=${item.tone === 'error' ? 'alert' : 'status'} className=${'toast toast--' + (item.tone || 'neutral')}>
          <${Icon} name=${item.tone === 'error' ? 'alert' : item.tone === 'success' ? 'checkCircle' : 'info'} size=${17} />
          <span>${item.message}</span>
        </div>`;
      })}
    </div>`;
  }

  // Campo de contraseña con botón para mostrarla u ocultarla.
  function PasswordInput(props) {
    const [visible, setVisible] = useState(false);
    return html`<div className="password-field">
      <input id=${props.id} className="input" type=${visible ? 'text' : 'password'}
        autoComplete=${props.autoComplete || 'current-password'} value=${props.value}
        aria-invalid=${props.invalid ? 'true' : null} placeholder=${props.placeholder || ''}
        maxLength="128" onChange=${function (e) { props.onChange(e.target.value); }} />
      <button type="button" className="icon-btn password-toggle" onClick=${function () { setVisible(!visible); }}
        aria-label=${visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        <${Icon} name=${visible ? 'eyeOff' : 'eye'} size=${18} />
      </button>
    </div>`;
  }

  // Cifra con etiqueta. Varias juntas forman la franja de indicadores.
  function Stat(props) {
    const content = html`
      <span className=${'stat-icon stat-icon--' + (props.tone || 'neutral')}><${Icon} name=${props.icon || 'info'} size=${18} /></span>
      <span className="stat-text">
        <span className="stat-value">${props.value}</span>
        <span className="stat-label">${props.label}</span>
      </span>`;
    if (props.onClick) {
      return html`<button type="button" className="stat stat--link" onClick=${props.onClick}>${content}</button>`;
    }
    return html`<div className="stat">${content}</div>`;
  }

  function TypeLabel(props) {
    const meta = B.data.USER_TYPES[props.type];
    return html`<span>${props.short && meta ? meta.short : meta ? meta.label : props.type}</span>`;
  }

  function BookStateBadge(props) {
    const tone = props.state === 'Disponible' ? 'green' : props.state === 'Archivado' ? 'neutral' : 'amber';
    return html`<span className=${'badge badge--' + tone}>${props.state}</span>`;
  }

  B.ui = B.ui || {};
  Object.assign(B.ui, {
    html: html,
    Icon: Icon,
    Avatar: Avatar,
    BookCover: BookCover,
    Badge: Badge,
    StatusBadge: StatusBadge,
    BookStateBadge: BookStateBadge,
    PageHead: PageHead,
    Modal: Modal,
    Empty: Empty,
    Field: Field,
    DataTable: DataTable,
    ToastHost: ToastHost,
    TypeLabel: TypeLabel,
    PasswordInput: PasswordInput,
    Stat: Stat,
    usePersistentState: usePersistentState,
    setViewMemory: setViewMemory,
    clearViewMemory: clearViewMemory,
    AppContext: AppContext,
    useApp: useApp,
    useDb: useDb
  });
})(window);
