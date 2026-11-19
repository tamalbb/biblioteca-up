/* Batería de pruebas de la lógica de negocio. Se ejecuta sin interfaz y
   trabaja sobre una base de datos de prueba independiente de la real. */
(function (global) {
  'use strict';

  function runCoreTests() {
    const B = global.Biblio;
    const H = B.helpers;
    const S = B.services;
    const results = [];
    const baseClock = new Date('2026-11-11T10:00:00');
    let environment = 0;

    function fresh() {
      environment++;
      B.store.setClock(function () { return new Date(baseClock.getTime()); });
      B.store.init({
        data: B.data.createInitialDb(),
        storageKey: 'biblioup.test.db.' + environment,
        sessionKey: 'biblioup.test.session.' + environment,
        sessionUserId: null
      });
    }

    function db() {
      return B.store.getDb();
    }

    function test(name, fn) {
      try {
        fresh();
        fn();
        results.push({ name: name, ok: true, detail: '' });
      } catch (error) {
        results.push({ name: name, ok: false, detail: error && error.message ? error.message : String(error) });
      }
    }

    function ok(condition, message) {
      if (!condition) throw new Error(message || 'La condición no se cumplió.');
    }

    function eq(actual, expected, message) {
      if (actual !== expected) {
        throw new Error((message || 'Valor inesperado') + ': se esperaba «' + expected + '», se obtuvo «' + actual + '».');
      }
    }

    function includes(text, fragment, message) {
      if (String(text || '').toLowerCase().indexOf(String(fragment).toLowerCase()) < 0) {
        throw new Error((message || 'Texto no encontrado') + ': «' + text + '» no incluye «' + fragment + '».');
      }
    }

    function fails(fn, fragment, message) {
      let thrown = null;
      try { fn(); } catch (error) { thrown = error; }
      ok(thrown, message || 'Se esperaba un error y no ocurrió.');
      if (fragment) includes(thrown.message, fragment, message || 'Mensaje de error distinto al esperado');
      return thrown;
    }

    function userById(id) {
      return db().users.find(function (u) { return u.id === id; });
    }

    let visitorSeq = 0;
    function newVisitor(label) {
      visitorSeq++;
      return S.registerUser({
        type: 'visitante',
        name: (label || 'Visitante') + ' ' + visitorSeq,
        email: 'visitante' + environment + '_' + visitorSeq + '@correo.mx',
        password: 'Biblioteca2026',
        idType: 'INE',
        idNumber: '900000' + String(environment) + String(visitorSeq).padStart(3, '0'),
        phone: '667 100 2000'
      });
    }

    function request(userId, bookId) {
      const today = H.todayISO();
      return S.requestLoan(userId, {
        bookId: bookId,
        pickupDate: today,
        dueDate: H.addDays(today, 20)
      });
    }

    function deliveredLoan(userId, bookId) {
      const loan = request(userId, bookId);
      S.approveLoan('usr_admin', loan.id);
      S.deliverLoan('usr_admin', loan.id, { identityConfirmed: true });
      return db().loans.find(function (l) { return l.id === loan.id; });
    }

    // 1. Registro de alumno institucional y autorización de matrícula
    test('1. Un alumno se registra y su matrícula es autorizada', function () {
      const id = S.registerUser({
        type: 'institucional', name: 'Ana López', email: 'ana.lopez@uas.edu.mx',
        password: 'Biblioteca2026', matricula: '2210001-1', career: 'Derecho'
      });
      eq(userById(id).status, 'pendiente', 'El registro institucional debe quedar pendiente');
      eq(userById(id).type, 'institucional');
      S.login('ana.lopez@uas.edu.mx', 'Biblioteca2026');
      fails(function () { request(id, 'book_13'); }, 'pendiente', 'No debe poder solicitar sin validación');

      S.approveMatricula('usr_admin', id);
      eq(userById(id).status, 'activo', 'La cuenta debe quedar activa');
      ok(S.notificationsFor(id).some(function (n) { return n.title === 'Cuenta validada'; }), 'Debe recibir la notificación de cuenta validada');
      const loan = request(id, 'book_13');
      eq(loan.status, 'pendiente');
    });

    // 2. Registro de visitante
    test('2. Un visitante se registra y recibe las instrucciones de identificación', function () {
      const id = newVisitor('Tomás');
      eq(userById(id).status, 'activo', 'El visitante debe quedar activo');
      const note = S.notificationsFor(id).find(function (n) { return n.kind === 'cuenta'; });
      ok(note, 'Debe recibir una notificación de bienvenida');
      includes(note.message, 'INE', 'La notificación debe indicar qué identificación presentar');
      request(id, 'book_13');
    });

    // 3. Solicitud con fechas válidas
    test('3. Un usuario solicita un libro y selecciona fechas válidas', function () {
      const id = newVisitor();
      const today = H.todayISO();
      const loan = S.requestLoan(id, {
        bookId: 'book_13', pickupDate: H.addDays(today, 2), dueDate: H.addDays(today, 22)
      });
      eq(loan.status, 'pendiente');
      eq(loan.pickupDate, H.addDays(today, 2));
      eq(loan.dueDate, H.addDays(today, 22));

      fails(function () {
        S.requestLoan(id, { bookId: 'book_14', pickupDate: H.addDays(today, -1), dueDate: H.addDays(today, 10) });
      }, 'anterior a hoy', 'No se permiten fechas pasadas');
      fails(function () {
        S.requestLoan(id, { bookId: 'book_14', pickupDate: today, dueDate: H.addDays(today, 31) });
      }, 'plazo máximo', 'No se permiten plazos mayores a 30 días');
      fails(function () {
        S.requestLoan(id, { bookId: 'book_14', pickupDate: H.addDays(today, 3), dueDate: H.addDays(today, 2) });
      }, 'posterior', 'La devolución debe ser posterior a la recogida');
    });

    // 4. Aprobación administrativa
    test('4. El administrador aprueba una solicitud', function () {
      const id = newVisitor();
      const loan = request(id, 'book_14');
      S.approveLoan('usr_admin', loan.id);
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'aprobado');
      eq(db().loans.find(function (l) { return l.id === loan.id; }).approvedBy, 'usr_admin');
    });

    // 5. Notificación al usuario
    test('5. El usuario recibe la notificación de aprobación', function () {
      const id = newVisitor();
      const loan = request(id, 'book_15');
      S.approveLoan('usr_admin', loan.id);
      const note = S.notificationsFor(id).find(function (n) { return n.kind === 'aprobacion'; });
      ok(note, 'Debe existir una notificación de aprobación');
      includes(note.message, 'aprobada');
    });

    // 6 y 7. Entrega física y actualización de disponibilidad
    test('6. El administrador registra la entrega y la disponibilidad se actualiza', function () {
      const id = newVisitor();
      const before = S.availableCopies(db(), 'book_2');
      const loan = request(id, 'book_2');
      eq(S.availableCopies(db(), 'book_2'), before, 'Una solicitud pendiente no reserva ejemplar');
      S.approveLoan('usr_admin', loan.id);
      eq(S.availableCopies(db(), 'book_2'), before - 1, 'La aprobación reserva el ejemplar');
      fails(function () {
        S.deliverLoan('usr_admin', loan.id, { identityConfirmed: false });
      }, 'Confirma que verificaste', 'Se debe confirmar la identidad');
      S.deliverLoan('usr_admin', loan.id, { identityConfirmed: true });
      const stored = db().loans.find(function (l) { return l.id === loan.id; });
      eq(stored.status, 'entregado');
      ok(stored.deliveredAt, 'Debe guardarse la fecha de entrega');
      eq(stored.deliveredBy, 'usr_admin');
      eq(S.availableCopies(db(), 'book_2'), before - 1, 'El ejemplar entregado deja de estar disponible');
    });

    test('7. Evitar que dos usuarios reserven el último ejemplar', function () {
      const a = newVisitor('Primero');
      const b = newVisitor('Segundo');
      const loanA = request(a, 'book_12');
      const loanB = request(b, 'book_12');
      eq(loanA.status, 'pendiente');
      eq(loanB.status, 'pendiente');
      S.approveLoan('usr_admin', loanA.id);
      eq(S.availableCopies(db(), 'book_12'), 0, 'El único ejemplar queda reservado');
      fails(function () { S.approveLoan('usr_admin', loanB.id); }, 'ejemplares libres', 'No debe aprobarse una segunda reserva del último ejemplar');
      fails(function () { request(b, 'book_12'); }, 'No hay ejemplares', 'No debe aceptarse otra solicitud sin ejemplares');
    });

    // 8 y 9. Devolución y disponibilidad
    test('8. El administrador registra la devolución', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_6');
      const result = S.returnLoan('usr_admin', loan.id, { condition: 'Buen estado' });
      eq(result.lateDays, 0);
      const stored = db().loans.find(function (l) { return l.id === loan.id; });
      eq(stored.status, 'devuelto');
      ok(stored.returnedAt, 'Debe guardarse la fecha de devolución');
      eq(S.availableCopies(db(), 'book_6'), 2, 'El ejemplar vuelve a estar disponible');
      ok(S.notificationsFor(id).some(function (n) { return n.kind === 'devolucion'; }), 'Debe notificarse la devolución');
    });

    test('9. El libro vuelve a aparecer como disponible en el catálogo', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_16');
      eq(S.bookState(db(), db().books.find(function (b) { return b.id === 'book_16'; })), 'Disponible');
      S.returnLoan('usr_admin', loan.id, {});
      const item = S.filterBooks({ availability: 'disponibles' }).find(function (i) { return i.book.id === 'book_16'; });
      ok(item, 'El libro debe aparecer en el filtro de disponibles');
      eq(item.available, 2);
    });

    // 10. Límite progresivo y solicitudes simultáneas
    test('10. Un usuario no puede superar su límite con solicitudes simultáneas', function () {
      const id = newVisitor();
      const limit = S.limitInfo(db(), userById(id));
      eq(limit.limit, 1, 'Un usuario nuevo debe tener límite de un libro');
      request(id, 'book_13');
      fails(function () { request(id, 'book_14'); }, 'límite', 'La segunda solicitud debe rechazarse');
      eq(S.limitInfo(db(), userById(id)).used, 1, 'La solicitud pendiente ocupa un lugar');
      eq(S.limitInfo(db(), userById(id)).availableSlots, 0);
    });

    test('10b. El límite crece al completar devoluciones a tiempo', function () {
      const id = newVisitor();
      let loan = deliveredLoan(id, 'book_13');
      S.returnLoan('usr_admin', loan.id, {});
      eq(S.limitInfo(db(), userById(id)).limit, 2, 'Con una devolución a tiempo el límite sube a 2');
      loan = deliveredLoan(id, 'book_14');
      S.returnLoan('usr_admin', loan.id, {});
      loan = deliveredLoan(id, 'book_15');
      S.returnLoan('usr_admin', loan.id, {});
      eq(S.limitInfo(db(), userById(id)).limit, 3, 'Con tres devoluciones el límite sube a 3');
    });

    // 11 y 12. Advertencias y suspensión
    test('11. Un usuario acumula tres advertencias y su cuenta se suspende', function () {
      const id = newVisitor();
      S.issueWarning('usr_admin', id, { reason: 'Incumplimiento de normas', message: 'Primera advertencia de prueba.' });
      S.issueWarning('usr_admin', id, { reason: 'Incumplimiento de normas', message: 'Segunda advertencia de prueba.' });
      eq(userById(id).status, 'activo', 'Con dos advertencias la cuenta sigue activa');
      S.issueWarning('usr_admin', id, { reason: 'Acumulación de retrasos', message: 'Tercera advertencia de prueba.' });
      eq(userById(id).status, 'suspendido', 'Con tres advertencias la cuenta se suspende');
      eq(S.activeWarnings(db(), userById(id)).length, 3);
      fails(function () { request(id, 'book_13'); }, 'suspendida', 'Una cuenta suspendida no puede solicitar');
    });

    test('12. El usuario recibe la notificación de suspensión', function () {
      const id = newVisitor();
      S.issueWarning('usr_admin', id, { reason: 'Normas', message: 'Uno' });
      S.issueWarning('usr_admin', id, { reason: 'Normas', message: 'Dos' });
      S.issueWarning('usr_admin', id, { reason: 'Normas', message: 'Tres' });
      const note = S.notificationsFor(id).find(function (n) { return n.kind === 'suspension'; });
      ok(note, 'Debe existir una notificación de suspensión');
      includes(note.message, 'Motivo');
    });

    test('12b. La sanción por retraso se genera una sola vez por préstamo', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_9');
      B.store.setClock(function () { return new Date('2026-12-25T10:00:00'); });
      S.sweep();
      const first = S.activeWarnings(db(), userById(id)).length;
      eq(first, 1, 'Debe generarse una advertencia por el retraso');
      S.sweep();
      eq(S.activeWarnings(db(), userById(id)).length, first, 'El proceso no debe duplicar advertencias');
      const unread = S.notificationsFor(id).filter(function (n) { return !n.read; }).length;
      ok(unread > 0, 'Debe recibir notificaciones del vencimiento');
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'vencido');
    });

    // 13. Devolución y reactivación
    test('13. Al devolver el libro pendiente la cuenta se reactiva según las reglas', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_10');
      S.suspendUser('usr_admin', id, {
        cause: 'libro', note: 'No devolvió el ejemplar en el plazo acordado.'
      });
      eq(userById(id).status, 'suspendido');
      fails(function () { request(id, 'book_13'); }, 'suspendida');
      const result = S.returnLoan('usr_admin', loan.id, { condition: 'Buen estado' });
      eq(result.autoReactivated, true, 'La devolución debe reactivar la cuenta');
      eq(userById(id).status, 'activo');
      ok(S.notificationsFor(id).some(function (n) { return n.kind === 'reactivacion'; }), 'Debe notificarse la reactivación');
      ok(db().audit.some(function (a) { return a.action === 'cuenta reactivada' && a.entityId === id; }), 'Debe quedar registro de quién autorizó');
    });

    test('13b. La reactivación por multa queda registrada', function () {
      const id = newVisitor();
      deliveredLoan(id, 'book_16');
      S.suspendUser('usr_admin', id, { cause: 'libro', note: 'Ejemplar no devuelto.' });
      S.reactivateUser('usr_admin', id, { resolution: 'multa_pagada', note: 'La institución autorizó el pago de la multa.' });
      eq(userById(id).status, 'activo');
      ok(S.notificationsFor(id).some(function (n) { return n.kind === 'reactivacion'; }));
      const audit = db().audit.filter(function (a) { return a.action === 'cuenta reactivada' && a.entityId === id; });
      eq(audit.length, 1);
      includes(audit[0].detail, 'multa pagada');
    });

    // 14. Recomendaciones
    test('14. Se muestran recomendaciones personalizadas', function () {
      const recs = S.recommendations('usr_jesus', 6);
      ok(recs.length > 0, 'Debe haber recomendaciones');
      ok(recs.some(function (r) { return r.book.category === 'Tecnología'; }), 'Debe recomendar libros afines a la tecnología');
      ok(recs.every(function (r) { return r.book.id !== 'book_1' && r.book.id !== 'book_3'; }), 'No debe recomendar libros que ya tiene');
      ok(recs[0].reason.length > 0);
    });

    // 15. Responsive (comprobación estructural, se complementa en el navegador)
    test('15. La hoja de estilos incluye adaptaciones para móvil y tablet', function () {
      const css = global.BiblioTestAssets && global.BiblioTestAssets.css;
      if (!css) return; // En Node se omite; el navegador la inyecta antes de ejecutar.
      ok(css.indexOf('@media (max-width: 1024px)') >= 0, 'Falta el punto de quiebre para tablet');
      ok(css.indexOf('@media (max-width: 720px)') >= 0, 'Falta el punto de quiebre para móvil');
      ok(css.indexOf('data-label') >= 0, 'Las tablas deben convertirse en tarjetas en móvil');
    });

    // Pruebas adicionales de validación y seguridad
    test('A. Se rechazan correos y matrículas duplicadas', function () {
      fails(function () {
        S.registerUser({
          type: 'institucional', name: 'Repetido Uno', email: 'estudiante@uas.edu.mx',
          password: 'Biblioteca2026', matricula: '2299999-9', career: 'Derecho'
        });
      }, 'ya está registrado', 'El correo duplicado debe rechazarse');

      fails(function () {
        S.registerUser({
          type: 'institucional', name: 'Repetido Dos', email: 'nuevo' + environment + '@uas.edu.mx',
          password: 'Biblioteca2026', matricula: '2115164-4', career: 'Derecho'
        });
      }, 'matrícula', 'La matrícula duplicada debe rechazarse');
    });

    test('B. Las solicitudes duplicadas no se registran dos veces', function () {
      const id = newVisitor();
      const today = H.todayISO();
      const payload = { bookId: 'book_13', pickupDate: today, dueDate: H.addDays(today, 15), requestKey: 'token-123' };
      const first = S.requestLoan(id, payload);
      const second = S.requestLoan(id, payload);
      eq(first.id, second.id, 'La misma operación debe devolver la misma solicitud');
      eq(db().loans.filter(function (l) { return l.userId === id; }).length, 1);
      fails(function () {
        S.requestLoan(id, { bookId: 'book_13', pickupDate: today, dueDate: H.addDays(today, 15) });
      }, 'Ya tienes una solicitud', 'No se debe duplicar el mismo libro');
    });

    test('C. Un usuario no puede ejecutar funciones administrativas', function () {
      const id = newVisitor();
      const loan = request(id, 'book_13');
      fails(function () { S.approveLoan(id, loan.id); }, 'permisos', 'Un usuario normal no debe aprobar solicitudes');
      fails(function () { S.issueWarning(id, 'usr_jesus', { reason: 'Prueba' }); }, 'permisos');
    });

    test('D. La cancelación libera la disponibilidad', function () {
      const id = newVisitor();
      const before = S.availableCopies(db(), 'book_4');
      const loan = request(id, 'book_4');
      S.approveLoan('usr_admin', loan.id);
      eq(S.availableCopies(db(), 'book_4'), before - 1);
      S.cancelLoan('usr_admin', loan.id, 'El usuario no pudo acudir en la fecha acordada.');
      eq(S.availableCopies(db(), 'book_4'), before, 'Al cancelar se libera el ejemplar');
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'cancelado');
    });

    test('E. El administrador no puede dejar ejemplares por debajo de lo comprometido', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_15');
      eq(S.committedCopies(db(), 'book_15'), 1);
      fails(function () {
        S.updateBook('usr_admin', 'book_15', { copiesTotal: 0 });
      }, 'comprometidos', 'No se puede reducir el inventario por debajo de los préstamos');
      S.updateBook('usr_admin', 'book_15', { copiesTotal: 3 });
      eq(db().books.find(function (b) { return b.id === 'book_15'; }).copiesTotal, 3);
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'entregado');
    });

    test('F. La configuración de límites se valida', function () {
      fails(function () {
        S.updateSettings('usr_admin', { loanDays: 45, graceDays: 3, warningLimit: 3, warningExpiryDays: 180, pickupWindowDays: 7, dueSoonDays: 3, maxBooksPerUser: 5 });
      }, '30', 'El plazo no puede exceder un mes');
      fails(function () {
        S.updateSettings('usr_admin', { loanDays: 30, graceDays: 3, warningLimit: 3, warningExpiryDays: 180, pickupWindowDays: 7, dueSoonDays: 3, maxBooksPerUser: 5, limitSteps: [{ returns: 0, limit: 5 }, { returns: 1, limit: 2 }] });
      }, 'primer nivel', 'La tabla de límites debe iniciar en uno');
      S.updateSettings('usr_admin', { loanDays: 21, graceDays: 2, warningLimit: 3, warningExpiryDays: 180, pickupWindowDays: 5, dueSoonDays: 2, maxBooksPerUser: 5 });
      eq(db().settings.loanDays, 21);
    });

    test('G. La suspensión automática impide nuevas solicitudes', function () {
      const id = newVisitor();
      deliveredLoan(id, 'book_7');
      S.issueWarning('usr_admin', id, { reason: 'Daño al material', message: 'Uno' });
      S.issueWarning('usr_admin', id, { reason: 'Daño al material', message: 'Dos' });
      S.suspendUser('usr_admin', id, { cause: 'normas', note: 'Incumplimiento reiterado de las normas de entrega.' });
      fails(function () { request(id, 'book_13'); }, 'suspendida');
      fails(function () { S.registerUser({ type: 'institucional', name: 'Cuenta Duplicada', email: 'estudiante@uas.edu.mx', password: 'Biblioteca2026', matricula: '2210002-2', career: 'Derecho' }); }, 'ya está registrado');
    });

    // Regresiones de la auditoría (versión 2.1)
    test('H. El único ejemplar de un título puede aprobarse y entregarse', function () {
      const id = newVisitor();
      const loan = request(id, 'book_12');
      S.approveLoan('usr_admin', loan.id);
      eq(S.availableCopies(db(), 'book_12'), 0, 'El ejemplar queda apartado');
      S.deliverLoan('usr_admin', loan.id, { identityConfirmed: true });
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'entregado');
    });

    test('I. Tres avisos escalonados por un préstamo vencido suspenden la cuenta', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_9');
      const at = function (days) {
        const date = H.fromISODate(H.addDays(loan.dueDate, days));
        date.setHours(10);
        B.store.setClock(function () { return new Date(date.getTime()); });
        S.sweep();
      };
      at(1);
      eq(userById(id).warnings.length, 0, 'Dentro de la tolerancia no hay advertencia');
      at(3);
      eq(userById(id).warnings.length, 1, 'Primer aviso al terminar la tolerancia');
      at(4); at(9);
      eq(userById(id).warnings.length, 1, 'No se repite antes del intervalo');
      at(10);
      eq(userById(id).warnings.length, 2, 'Segundo aviso tras el intervalo');
      eq(userById(id).status, 'activo');
      at(17);
      eq(userById(id).warnings.length, 3, 'Tercer aviso');
      eq(userById(id).status, 'suspendido', 'Al tercer aviso la cuenta se bloquea');
      at(40);
      eq(userById(id).warnings.length, 3, 'No se generan avisos después del bloqueo');
      const suspensions = S.notificationsFor(id).filter(function (n) { return n.kind === 'suspension'; });
      eq(suspensions.length, 1, 'La suspensión se notifica una sola vez');
      eq(userById(id).sanctions.length, 1, 'La sanción queda en el historial con su motivo');
    });

    test('J. Los recordatorios de vencimiento no se envían a diario', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_9');
      for (let day = 1; day <= 2; day++) {
        const date = H.fromISODate(H.addDays(loan.dueDate, day));
        date.setHours(10);
        B.store.setClock(function () { return new Date(date.getTime()); });
        S.sweep(); S.sweep();
      }
      const overdue = S.notificationsFor(id).filter(function (n) { return n.kind === 'vencido'; });
      eq(overdue.length, 1, 'Un solo aviso de vencimiento en los dos primeros días');
    });

    test('K. Un ejemplar reportado como no devuelto puede recuperarse', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_10');
      S.markLoanLost('usr_admin', loan.id, 'Sin respuesta del usuario.');
      eq(userById(id).status, 'suspendido');
      eq(S.notificationsFor(id).filter(function (n) { return n.kind === 'suspension'; }).length, 1, 'Sin avisos de suspensión duplicados');
      const before = S.availableCopies(db(), 'book_10');
      const result = S.returnLoan('usr_admin', loan.id, { condition: 'Buen estado' });
      eq(result.autoReactivated, true, 'Al entregar el ejemplar la cuenta se reactiva');
      eq(S.availableCopies(db(), 'book_10'), before + 1, 'El ejemplar vuelve al inventario');
    });

    test('L. El pago de la multa salda el ejemplar no devuelto', function () {
      const id = newVisitor();
      const loan = deliveredLoan(id, 'book_10');
      S.markLoanLost('usr_admin', loan.id, '');
      S.reactivateUser('usr_admin', id, { resolution: 'multa_pagada', note: 'Pago registrado en caja.' });
      ok(db().loans.find(function (l) { return l.id === loan.id; }).settledAt, 'El préstamo queda saldado');
      ok(request(id, 'book_13'), 'El usuario puede volver a solicitar libros');
    });

    test('M. Un registro rechazado puede aprobarse después', function () {
      const id = S.registerUser({
        type: 'institucional', name: 'Alumna Revisada', email: 'revisada@uas.edu.mx',
        password: 'Biblioteca2026', matricula: '2299001-1', career: 'Derecho'
      });
      S.rejectMatricula('usr_admin', id, 'La matrícula no coincide con la credencial.');
      eq(userById(id).status, 'rechazado');
      S.approveMatricula('usr_admin', id);
      eq(userById(id).status, 'activo');
    });

    test('N. El catálogo se puede buscar por ISBN y editorial', function () {
      eq(S.filterBooks({ query: '978-607-32-3074-4' }).length, 1);
      eq(S.filterBooks({ query: '9786073230744' })[0].book.id, 'book_1', 'El ISBN se reconoce sin guiones');
      ok(S.filterBooks({ query: 'Reverté' }).length >= 1);
    });

    test('O. Los datos opcionales del libro se validan y no se guardan como cero', function () {
      const base = { title: 'Título de prueba', author: 'Autora', category: 'Ciencia', topic: 'Física', genre: 'Académico', description: 'Descripción suficientemente larga.', copiesTotal: 1 };
      const id = S.createBook('usr_admin', Object.assign({}, base, { year: null, pages: null }));
      const book = db().books.find(function (b) { return b.id === id; });
      eq(book.year, null); eq(book.pages, null);
      fails(function () { S.createBook('usr_admin', Object.assign({}, base, { pages: -5 })); }, 'páginas');
      fails(function () { S.createBook('usr_admin', Object.assign({}, base, { isbn: '123' })); }, 'ISBN');
    });

    test('P. Las contraseñas se guardan con PBKDF2 y las cuentas antiguas se migran', function () {
      const id = newVisitor();
      const user = userById(id);
      eq(user.hashAlg, 'pbkdf2-sha256');
      ok(user.passwordHash.length === 64 && user.passwordHash.indexOf('Biblioteca2026') < 0);
      fails(function () { S.login(user.email, 'incorrecta1'); }, 'no son correctos');
      eq(S.login(user.email, 'Biblioteca2026'), id);
    });

    test('Q. Cinco intentos fallidos bloquean el acceso temporalmente', function () {
      const id = newVisitor();
      const email = userById(id).email;
      for (let i = 0; i < 4; i++) fails(function () { S.login(email, 'malaClave' + i); }, 'no son correctos');
      fails(function () { S.login(email, 'malaClave9'); }, 'bloqueó');
      fails(function () { S.login(email, 'Biblioteca2026'); }, 'Demasiados intentos');
      B.store.setClock(function () { return new Date(baseClock.getTime() + 6 * 60000); });
      eq(S.login(email, 'Biblioteca2026'), id, 'Tras el bloqueo se puede entrar');
    });

    test('R. Cambio y restablecimiento de contraseña', function () {
      const id = newVisitor();
      const email = userById(id).email;
      fails(function () { S.changePassword(id, 'otraClave1', 'NuevaClave2027'); }, 'actual');
      fails(function () { S.changePassword(id, 'Biblioteca2026', 'corta'); }, '8 caracteres');
      S.changePassword(id, 'Biblioteca2026', 'NuevaClave2027');
      eq(S.login(email, 'NuevaClave2027'), id);
      fails(function () { S.resetPassword(id, 'usr_jesus', 'Temporal2027'); }, 'administrador');
      S.resetPassword('usr_admin', id, 'Temporal2027');
      eq(S.login(email, 'Temporal2027'), id);
      eq(userById(id).mustChangePassword, true);
    });

    test('S. Un ejemplar apartado que no se recoge se libera', function () {
      const id = newVisitor();
      const loan = request(id, 'book_12');
      S.approveLoan('usr_admin', loan.id);
      B.store.setClock(function () { return new Date(baseClock.getTime() + 3 * H.DAY_MS); });
      S.sweep();
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'listo', 'Dentro del plazo sigue apartado');
      B.store.setClock(function () { return new Date(baseClock.getTime() + 4 * H.DAY_MS); });
      S.sweep();
      eq(db().loans.find(function (l) { return l.id === loan.id; }).status, 'cancelado');
      eq(S.availableCopies(db(), 'book_12'), 1, 'El ejemplar vuelve a estar disponible');
    });

    test('T. Un respaldo dañado o sin administrador no se restaura', function () {
      fails(function () { B.store.replaceDb({ users: [{ id: 'x', name: 'X', email: 'x@x.mx' }], books: [], loans: [] }); }, 'administradora');
      fails(function () { B.store.replaceDb('texto'); }, 'válida');
      const copy = JSON.parse(JSON.stringify(db()));
      copy.users.push({ id: 'raro', name: 'Tipo raro', email: 'RARO@x.mx', type: 'inexistente', status: 'otro', photo: 'javascript:alert(1)' });
      copy.loans.push({ id: 'roto', status: 'inventado' });
      B.store.replaceDb(copy);
      const odd = userById('raro');
      eq(odd.type, 'visitante'); eq(odd.status, 'pendiente'); eq(odd.photo, null); eq(odd.email, 'raro@x.mx');
      ok(!db().loans.some(function (l) { return l.id === 'roto'; }), 'Los préstamos inválidos se descartan');
    });

    test('U. En producción la base inicia vacía y se crea el primer administrador', function () {
      B.store.init({ data: B.data.createInitialDb({ demo: false }), storageKey: 'biblioup.test.prod.' + environment, sessionKey: 'biblioup.test.prod.s.' + environment, sessionUserId: null });
      eq(db().users.length, 0); eq(db().books.length, 0);
      eq(S.needsSetup(), true);
      const id = S.createFirstAdmin({ name: 'Responsable de Biblioteca', email: 'responsable@uas.edu.mx', password: 'Biblioteca2026' });
      eq(userById(id).role, 'admin');
      fails(function () { S.createFirstAdmin({ name: 'Otra Persona', email: 'otra@uas.edu.mx', password: 'Biblioteca2026' }); }, 'ya tiene');
    });

    test('V. La biblioteca puede corregir la matrícula de un usuario', function () {
      S.adminUpdateUser('usr_admin', 'usr_mariana', { matricula: 'ITV-2024-119' });
      eq(userById('usr_mariana').matricula, 'ITV-2024-119');
      fails(function () { S.adminUpdateUser('usr_admin', 'usr_mariana', { matricula: '2115164-4' }); }, 'ya está registrada');
      fails(function () { S.adminUpdateUser('usr_jesus', 'usr_mariana', { name: 'Otro Nombre' }); }, 'administrador');
    });

    test('W. Todas las cuentas de demostración pueden iniciar sesión', function () {
      ['admin@biblioup.mx', 'estudiante@uas.edu.mx', 'mariana@correo.mx', 'tomas@correo.mx', 'diego@correo.mx'].forEach(function (email) {
        ok(S.login(email, '123456'), 'No se pudo entrar con ' + email);
      });
      eq(userById('usr_diego').status, 'suspendido');
    });

    test('X. Una base guardada con la versión 2.0 se actualiza sin perder datos', function () {
      const old = JSON.parse(JSON.stringify(db()));
      old.version = 2;
      delete old.settings.warningIntervalDays; delete old.settings.holdDays;
      old.users.forEach(function (u) { delete u.hashAlg; delete u.hashIterations; u.passwordHash = 'no-coincide'; });
      old.loans.forEach(function (l) { delete l.warningCount; delete l.lastWarningDate; });
      const before = { users: old.users.length, books: old.books.length, loans: old.loans.length };
      B.store.init({ data: old, storageKey: 'biblioup.test.old.' + environment, sessionKey: 'biblioup.test.old.s.' + environment, sessionUserId: null });
      eq(db().users.length, before.users); eq(db().books.length, before.books); eq(db().loans.length, before.loans);
      eq(db().settings.warningIntervalDays, 7); eq(db().settings.holdDays, 3);
      eq(db().loans.find(function (l) { return l.id === 'loan_seed_6'; }).warningCount, 1, 'Los préstamos con advertencia previa conservan su aviso');
    });

    test('Y. Los reportes usan la fecha del evento y no la de solicitud', function () {
      const month = S.reports(30);
      eq(month.requested, 4, 'Solicitudes de los últimos 30 días');
      eq(month.delivered, 2, 'Entregas de los últimos 30 días');
      eq(month.returned, 1, 'La devolución cuenta aunque la solicitud sea anterior');
      eq(month.onTimeRate, 100, 'La devolución fue puntual');
      eq(month.byStatus.entregado, 2, 'Distribución de las solicitudes del periodo');

      const week = S.reports(7);
      eq(week.requested, 3);
      eq(week.delivered, 1);
      eq(week.returned, 0);
      eq(week.onTimeRate, null);
    });

    test('Z. El CSV neutraliza fórmulas precedidas de espacios', function () {
      const csv = H.toCSV(['valor'], [['  =2+2'], ['normal']]);
      ok(csv.indexOf("'  =2+2") >= 0, 'La fórmula con espacios debe quedar como texto');
      ok(csv.indexOf('"normal"') >= 0, 'Los valores normales no se alteran');
    });

    test('AA. Navegar renueva la caducidad de la sesión', function () {
      B.store.setSession('usr_admin');
      B.store.setClock(function () { return new Date(baseClock.getTime() + 11 * 3600000); });
      B.store.touchSession();
      B.store.setClock(function () { return new Date(baseClock.getTime() + 22 * 3600000); });
      eq(B.store.sessionExpired(), false, 'La actividad debe renovar el plazo');
      B.store.setClock(function () { return new Date(baseClock.getTime() + 24 * 3600000); });
      eq(B.store.sessionExpired(), true, 'Sin actividad la sesión caduca');
      B.store.touchSession();
      eq(B.store.sessionExpired(), true, 'Una sesión vencida no se revive al navegar');
    });

    test('AB. Los servicios exigen que el actor coincida con la sesión', function () {
      const id = newVisitor();
      B.store.setSession(id);
      fails(function () { S.updateProfile('usr_admin', { name: 'Suplantación' }); }, 'sesión');
      fails(function () { S.changePassword('usr_admin', '123456', 'OtraClave2027'); }, 'sesión');
      fails(function () { S.approveLoan('usr_admin', 'loan_seed_4'); }, 'sesión');
      fails(function () { S.cancelLoan('usr_mariana', 'loan_seed_4', 'Motivo suficiente'); }, 'sesión');
      fails(function () { S.markAllNotificationsRead('usr_mariana'); }, 'sesión');
      S.markAllNotificationsRead(id);
      eq(S.unreadCount(id), 0, 'La cuenta con la sesión activa sí puede operar');
    });

    test('AC. Las imágenes se guardan por referencia y se hidratan al iniciar', function () {
      const photo = 'data:image/jpeg;base64,' + 'A'.repeat(24);
      B.store.transaction(function (draft) {
        draft.users.find(function (u) { return u.id === 'usr_mariana'; }).photo = photo;
      });
      B.store.attachImageKey('user', 'usr_mariana', 'img_user_1', true);
      const storedUser = JSON.parse(localStorage.getItem(B.store.keys().db)).users
        .find(function (u) { return u.id === 'usr_mariana'; });
      eq(storedUser.photo, null, 'La base no debe guardar el data URL con clave');
      eq(storedUser.photoKey, 'img_user_1');
      eq(userById('usr_mariana').photo, photo, 'La imagen permanece disponible en memoria');
      B.store.hydrateImages({ img_user_1: photo });
      eq(userById('usr_mariana').photo, photo, 'La imagen se recupera del almacén externo');

      const bookId = db().books[0].id;
      B.store.transaction(function (draft) {
        draft.books[0].cover = photo;
      });
      B.store.attachImageKey('book', bookId, 'img_book_1', true);
      const storedBook = JSON.parse(localStorage.getItem(B.store.keys().db)).books[0];
      eq(storedBook.cover, null, 'La portada tampoco debe ocupar localStorage');
      eq(storedBook.coverKey, 'img_book_1');
      B.store.hydrateImages({ img_book_1: photo });
      eq(findBookCover(bookId), photo, 'La portada se recupera del almacén externo');

      B.store.transaction(function (draft) {
        const user = draft.users.find(function (u) { return u.id === 'usr_mariana'; });
        user.photo = photo;
        user.photoKey = 'img_imported';
        user.photoPendingKey = '';
        user.photoInStore = false;
        draft.books[0].cover = photo;
        draft.books[0].coverKey = 'img_book_imported';
        draft.books[0].coverPendingKey = '';
        draft.books[0].coverInStore = false;
      });
      const imported = JSON.parse(localStorage.getItem(B.store.keys().db));
      eq(imported.users.find(function (u) { return u.id === 'usr_mariana'; }).photo, photo,
        'Una copia importada conserva la imagen hasta migrarla');
      eq(imported.books[0].cover, photo, 'Una copia importada conserva la portada hasta migrarla');
      B.store.attachImageKey('user', 'usr_mariana', 'img_imported', true);
      B.store.attachImageKey('book', bookId, 'img_book_imported', true);
      const migrated = JSON.parse(localStorage.getItem(B.store.keys().db));
      eq(migrated.users.find(function (u) { return u.id === 'usr_mariana'; }).photo, null,
        'Al confirmar la migración la imagen deja de ocupar localStorage');
      eq(migrated.books[0].cover, null,
        'Al confirmar la migración la portada deja de ocupar localStorage');
    });

    test('AD. Quitar una portada hidratada elimina su referencia', function () {
      B.store.setSession('usr_admin');
      const bookId = db().books[0].id;
      B.store.transaction(function (draft) {
        const book = draft.books[0];
        book.cover = null;
        book.coverKey = 'img_old';
        book.coverPendingKey = '';
        book.coverInStore = true;
      });
      S.updateBook('usr_admin', bookId, { cover: null });
      const book = db().books.find(function (b) { return b.id === bookId; });
      eq(book.cover, null);
      eq(book.coverKey, '', 'La clave debe limpiarse aunque la portada ya estuviera hidratada');
      eq(book.coverPendingKey, '');
    });

    function loanById(id) {
      return db().loans.find(function (l) { return l.id === id; });
    }

    function bookById(id) {
      return db().books.find(function (b) { return b.id === id; });
    }

    // Simula un navegador que rechaza las escrituras.
    function withBrokenStorage(errorName, fn) {
      const target = typeof Storage !== 'undefined' && localStorage instanceof Storage ? Storage.prototype : localStorage;
      const original = target.setItem;
      target.setItem = function () {
        const error = new Error('Escritura rechazada');
        error.name = errorName;
        throw error;
      };
      try { fn(); } finally { target.setItem = original; }
    }

    ['QuotaExceededError', 'SecurityError'].forEach(function (errorName) {
      test('AE. Se puede entrar y consultar sin poder guardar (' + errorName + ')', function () {
        withBrokenStorage(errorName, function () {
          const id = S.login('admin@biblioup.mx', '123456');
          eq(id, 'usr_admin');
          B.store.setSession(id);
          ok(userById(id).lastLoginAt, 'El acceso se refleja en memoria');
          includes(B.store.lastError(), 'exportar un respaldo', 'Debe avisarse del problema');
          eq(B.store.sessionExpired(), false, 'La sesión sigue activa aunque no se haya guardado');
          const note = S.notificationsFor(id).find(function (n) { return !n.read; });
          ok(note, 'La cuenta de prueba debe tener avisos sin leer');
          S.markNotificationRead(id, note.id);
          fails(function () { S.updateProfile(id, { name: 'Nombre Nuevo' }); }, 'almacenamiento', 'Los cambios normales se rechazan');
        });
        S.updateProfile('usr_admin', { name: 'Nombre Nuevo' });
        eq(B.store.lastError(), '', 'El aviso desaparece al volver a guardar');
      });
    });

    test('AF. Sin poder guardar, la contraseña incorrecta sigue contando intentos', function () {
      withBrokenStorage('QuotaExceededError', function () {
        for (let i = 0; i < 4; i++) fails(function () { S.login('admin@biblioup.mx', 'malaClave' + i); }, 'no son correctos');
        fails(function () { S.login('admin@biblioup.mx', 'malaClave9'); }, 'bloqueó');
        fails(function () { S.login('admin@biblioup.mx', '123456'); }, 'Demasiados intentos');
      });
    });

    test('AG. Una solicitud sin respuesta caduca al pasar su fecha de recogida', function () {
      const id = newVisitor();
      const loan = request(id, 'book_13');
      S.sweep();
      eq(loanById(loan.id).status, 'pendiente', 'El mismo día sigue pendiente');
      B.store.setClock(function () { return new Date(baseClock.getTime() + H.DAY_MS); });
      fails(function () { S.approveLoan('usr_admin', loan.id); }, 'ya pasó', 'No se aprueba con la fecha vencida');
      S.sweep();
      eq(loanById(loan.id).status, 'cancelado');
      eq(loanById(loan.id).cancelledBy, 'system');
      eq(S.limitInfo(db(), userById(id)).used, 0, 'El cupo del usuario se libera');
      eq(S.notificationsFor(id).filter(function (n) { return n.title === 'Solicitud vencida'; }).length, 1);
      const notifications = db().notifications.length;
      S.sweep();
      eq(db().notifications.length, notifications, 'La revisión no repite avisos');
    });

    test('AH. La revisión no escribe por préstamos con datos huérfanos', function () {
      B.store.transaction(function (draft) {
        draft.loans = [{ id: 'huerfano', status: 'pendiente', userId: 'nadie', bookId: 'ninguno', pickupDate: '2020-01-01', dueDate: '2020-01-10' }];
      });
      const stamp = db().meta.updatedAt;
      B.store.setClock(function () { return new Date(baseClock.getTime() + H.DAY_MS); });
      eq(S.sweep(), 0);
      eq(db().meta.updatedAt, stamp, 'No debe guardarse nada');
    });

    test('AI. Un extravío saldado da de baja el ejemplar y permite archivar', function () {
      const id = newVisitor();
      const bookId = S.createBook('usr_admin', { title: 'Único ejemplar', author: 'Autora', category: 'Ciencia', topic: 'Física', genre: 'Académico', description: 'Descripción suficientemente larga.', copiesTotal: 1 });
      const loan = deliveredLoan(id, bookId);
      S.markLoanLost('usr_admin', loan.id, '');
      fails(function () { S.setBookActive('usr_admin', bookId, false); }, 'No puedes archivar', 'Sin saldar sigue comprometido');
      S.reactivateUser('usr_admin', id, { resolution: 'multa_pagada', note: 'Pago registrado en caja.' });
      eq(bookById(bookId).copiesTotal, 0, 'El ejemplar perdido sale del inventario');
      eq(S.committedCopies(db(), bookId), 0);
      eq(S.availableCopies(db(), bookId), 0);
      ok(db().audit.some(function (a) { return a.action === 'ejemplar dado de baja' && a.entityId === bookId; }));
      S.setBookActive('usr_admin', bookId, false);
      eq(bookById(bookId).active, false);
    });

    test('AJ. La baja no altera la disponibilidad y se revierte al recuperar el ejemplar', function () {
      const id = newVisitor();
      const total = bookById('book_10').copiesTotal;
      const loan = deliveredLoan(id, 'book_10');
      S.markLoanLost('usr_admin', loan.id, '');
      const available = S.availableCopies(db(), 'book_10');
      S.reactivateUser('usr_admin', id, { resolution: 'multa_pagada', note: 'Pago registrado en caja.' });
      eq(bookById('book_10').copiesTotal, total - 1);
      eq(S.availableCopies(db(), 'book_10'), available, 'Los disponibles no cambian al saldar');
      S.returnLoan('usr_admin', loan.id, { condition: 'Buen estado' });
      eq(bookById('book_10').copiesTotal, total, 'El ejemplar recuperado vuelve al inventario');
      eq(S.availableCopies(db(), 'book_10'), available + 1);
    });

    test('AK. Los extravíos saldados anteriores se dan de baja una sola vez', function () {
      const id = newVisitor();
      const total = bookById('book_10').copiesTotal;
      const loan = deliveredLoan(id, 'book_10');
      const old = JSON.parse(JSON.stringify(db()));
      const stored = old.loans.find(function (l) { return l.id === loan.id; });
      stored.status = 'extraviado';
      stored.settledAt = H.nowISO();
      B.store.init({ data: old, storageKey: 'biblioup.test.baja.' + environment, sessionKey: 'biblioup.test.baja.s.' + environment, sessionUserId: null });
      eq(bookById('book_10').copiesTotal, total - 1);
      B.store.init({ data: JSON.parse(JSON.stringify(db())), sessionUserId: null });
      eq(bookById('book_10').copiesTotal, total - 1, 'Volver a cargar no descuenta otra vez');
    });

    test('AL. Un correo sin confirmar impide solicitar y cambiarlo exige confirmarlo', function () {
      const id = newVisitor();
      S.updateProfile(id, { email: 'correo.nuevo' + environment + '@correo.mx' });
      eq(userById(id).emailVerified, false);
      fails(function () { request(id, 'book_13'); }, 'Confirma tu correo');
      S.updateProfile('usr_admin', { email: 'admin.nuevo@biblioup.mx' });
      ok(userById('usr_admin').emailVerified !== false, 'El personal no requiere confirmación');
    });

    test('AM. Marcar avisos como leídos no modifica los registros anteriores', function () {
      const id = newVisitor();
      const before = S.notificationsFor(id)[0];
      Object.freeze(before);
      S.markNotificationRead(id, before.id);
      eq(before.read, false, 'El registro anterior se conserva');
      eq(S.notificationsFor(id)[0].read, true);
    });

    function findBookCover(id) {
      const book = db().books.find(function (b) { return b.id === id; });
      return book ? book.cover : null;
    }

    return results;
  }

  global.BiblioTests = { run: runCoreTests };
})(typeof window !== 'undefined' ? window : globalThis);
