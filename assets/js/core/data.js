/* Datos iniciales del sistema. En modo demostración se crean cuentas, libros
   y préstamos de ejemplo con fechas relativas al día actual; en producción
   (config.demoMode = false) la base inicia vacía. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const H = B.helpers;

  const BOOKS = [
    {
      id: 'book_1', title: 'Ingeniería de software', author: 'Ian Sommerville',
      isbn: '978-607-32-3074-4', category: 'Tecnología', topic: 'Ingeniería de software',
      genre: 'Académico', publisher: 'Pearson Educación', year: 2016, pages: 784,
      shelf: 'Estante A-1', copiesTotal: 4,
      description: 'Procesos, requisitos, diseño, pruebas y mantenimiento de sistemas. Un recorrido completo por el ciclo de vida del software con enfoque en proyectos reales.'
    },
    {
      id: 'book_2', title: 'Fundamentos de sistemas de bases de datos', author: 'Abraham Silberschatz',
      isbn: '978-607-15-1146-2', category: 'Tecnología', topic: 'Bases de datos',
      genre: 'Académico', publisher: 'McGraw-Hill', year: 2014, pages: 1168,
      shelf: 'Estante A-2', copiesTotal: 2,
      description: 'Modelo relacional, álgebra, SQL, normalización, transacciones y almacenamiento. Referencia habitual en cursos de bases de datos.'
    },
    {
      id: 'book_3', title: 'Redes de computadoras', author: 'Andrew S. Tanenbaum',
      isbn: '978-607-32-3660-9', category: 'Tecnología', topic: 'Redes',
      genre: 'Académico', publisher: 'Pearson Educación', year: 2012, pages: 960,
      shelf: 'Estante A-3', copiesTotal: 1,
      description: 'Capas de red, protocolos TCP/IP, enrutamiento y seguridad. Explica el funcionamiento de Internet desde el medio físico hasta las aplicaciones.'
    },
    {
      id: 'book_4', title: 'Inteligencia artificial: un enfoque moderno', author: 'Stuart Russell y Peter Norvig',
      isbn: '978-607-32-4033-0', category: 'Tecnología', topic: 'Inteligencia artificial',
      genre: 'Académico', publisher: 'Pearson Educación', year: 2021, pages: 1132,
      shelf: 'Estante A-4', copiesTotal: 3,
      description: 'Agentes inteligentes, búsqueda, representación del conocimiento, aprendizaje automático y razonamiento probabilístico.'
    },
    {
      id: 'book_5', title: 'Código limpio', author: 'Robert C. Martin',
      isbn: '978-84-415-3535-0', category: 'Tecnología', topic: 'Programación',
      genre: 'Divulgación', publisher: 'Anaya Multimedia', year: 2012, pages: 464,
      shelf: 'Estante A-5', copiesTotal: 2,
      description: 'Buenas prácticas para escribir código legible, mantenible y fácil de probar. Ejemplos concretos sobre nombres, funciones, errores y pruebas.'
    },
    {
      id: 'book_6', title: 'Introducción a los algoritmos', author: 'Thomas H. Cormen',
      isbn: '978-84-291-5455-9', category: 'Tecnología', topic: 'Algoritmos',
      genre: 'Académico', publisher: 'Reverté', year: 2013, pages: 1312,
      shelf: 'Estante A-6', copiesTotal: 2,
      description: 'Análisis de complejidad, ordenamiento, estructuras de datos, grafos y programación dinámica con demostraciones formales.'
    },
    {
      id: 'book_7', title: 'Cien años de soledad', author: 'Gabriel García Márquez',
      isbn: '978-84-376-0494-7', category: 'Literatura', topic: 'Novela latinoamericana',
      genre: 'Ficción', publisher: 'Alfaguara', year: 2017, pages: 432,
      shelf: 'Estante B-1', copiesTotal: 3,
      description: 'La historia de la familia Buendía en Macondo. Una de las obras centrales del realismo mágico hispanoamericano.'
    },
    {
      id: 'book_8', title: 'El nombre de la rosa', author: 'Umberto Eco',
      isbn: '978-84-264-1995-4', category: 'Literatura', topic: 'Novela histórica',
      genre: 'Ficción', publisher: 'Lumen', year: 2019, pages: 640,
      shelf: 'Estante B-2', copiesTotal: 2,
      description: 'Una abadía medieval, una serie de muertes y un bibliotecario que investiga. Novela de misterio con trasfondo filosófico.'
    },
    {
      id: 'book_9', title: 'Breve historia del tiempo', author: 'Stephen Hawking',
      isbn: '978-607-31-4212-2', category: 'Ciencia', topic: 'Divulgación científica',
      genre: 'Divulgación', publisher: 'Planeta', year: 2018, pages: 256,
      shelf: 'Estante C-1', copiesTotal: 2,
      description: 'Del Big Bang a los agujeros negros: una explicación accesible sobre el origen, la estructura y el destino del universo.'
    },
    {
      id: 'book_10', title: 'Sapiens: de animales a dioses', author: 'Yuval Noah Harari',
      isbn: '978-607-747-066-4', category: 'Historia', topic: 'Historia de la humanidad',
      genre: 'Divulgación', publisher: 'Debate', year: 2014, pages: 496,
      shelf: 'Estante C-2', copiesTotal: 3,
      description: 'Una revisión de la historia humana desde los primeros grupos de cazadores hasta las sociedades contemporáneas.'
    },
    {
      id: 'book_11', title: 'Pensar rápido, pensar despacio', author: 'Daniel Kahneman',
      isbn: '978-607-31-2447-0', category: 'Psicología', topic: 'Psicología cognitiva',
      genre: 'Divulgación', publisher: 'Debate', year: 2012, pages: 672,
      shelf: 'Estante C-3', copiesTotal: 2,
      description: 'Dos sistemas de pensamiento y los sesgos que condicionan las decisiones cotidianas. Una obra clave de la economía conductual.'
    },
    {
      id: 'book_12', title: 'La riqueza de las naciones', author: 'Adam Smith',
      isbn: '978-84-206-7426-2', category: 'Economía', topic: 'Economía política',
      genre: 'Académico', publisher: 'Alianza Editorial', year: 2011, pages: 872,
      shelf: 'Estante D-1', copiesTotal: 1,
      description: 'Texto fundacional de la economía moderna: división del trabajo, mercados, acumulación de capital y función del Estado.'
    },
    {
      id: 'book_13', title: 'Cálculo de una variable', author: 'James Stewart',
      isbn: '978-607-522-093-3', category: 'Matemáticas', topic: 'Cálculo',
      genre: 'Académico', publisher: 'Cengage Learning', year: 2018, pages: 936,
      shelf: 'Estante D-2', copiesTotal: 5,
      description: 'Límites, derivadas, integrales y aplicaciones, con ejemplos resueltos y ejercicios graduados por dificultad.'
    },
    {
      id: 'book_14', title: 'No me hagas pensar', author: 'Steve Krug',
      isbn: '978-84-415-2751-5', category: 'Tecnología', topic: 'Diseño de interfaz',
      genre: 'Divulgación', publisher: 'Anaya Multimedia', year: 2014, pages: 216,
      shelf: 'Estante A-7', copiesTotal: 2,
      description: 'Principios de usabilidad para la web: jerarquía visual, navegación, pruebas con usuarios y errores frecuentes de diseño.'
    },
    {
      id: 'book_15', title: 'Orgullo y prejuicio', author: 'Jane Austen',
      isbn: '978-84-376-2414-3', category: 'Literatura', topic: 'Novela romántica',
      genre: 'Ficción', publisher: 'Cátedra', year: 2016, pages: 512,
      shelf: 'Estante B-3', copiesTotal: 2,
      description: 'Elizabeth Bennet y el señor Darcy en la Inglaterra rural del siglo XIX. Una novela sobre clase, matrimonio y primeras impresiones.'
    },
    {
      id: 'book_16', title: 'Veinte poemas de amor y una canción desesperada', author: 'Pablo Neruda',
      isbn: '978-84-376-0693-4', category: 'Literatura', topic: 'Poesía latinoamericana',
      genre: 'Ficción', publisher: 'Cátedra', year: 2015, pages: 168,
      shelf: 'Estante B-4', copiesTotal: 2,
      description: 'Poemario publicado en 1924. Una de las obras más difundidas de la poesía en lengua española.'
    }
  ];

  const SETTINGS = {
    institutionName: 'Universidad Autónoma de Sinaloa',
    libraryName: 'Biblioteca Central',
    loanDays: 30,
    graceDays: 3,
    warningLimit: 3,
    warningExpiryDays: 180,
    // Días entre un aviso y el siguiente mientras el préstamo siga vencido.
    warningIntervalDays: 7,
    pickupWindowDays: 7,
    // Días que un ejemplar apartado espera al usuario antes de liberarse.
    holdDays: 3,
    dueSoonDays: 3,
    maxBooksPerUser: 5,
    limitSteps: [
      { returns: 0, limit: 1 },
      { returns: 1, limit: 2 },
      { returns: 3, limit: 3 },
      { returns: 5, limit: 4 },
      { returns: 7, limit: 5 }
    ],
    fineEnabled: true,
    visitanteIdNote: 'INE, pasaporte o licencia de conducir vigente con fotografía',
    externaIdNote: 'credencial escolar vigente de tu institución y una identificación oficial'
  };

  function defaultSettings() {
    return JSON.parse(JSON.stringify(SETTINGS));
  }

  // Base vacía para producción: sin cuentas, libros ni préstamos de ejemplo.
  // La primera persona que abre el sistema crea la cuenta administradora.
  function createEmptyDb() {
    const timestamp = H.nowISO();
    return {
      version: 3,
      meta: { createdAt: timestamp, updatedAt: timestamp, demo: false },
      users: [], books: [], loans: [], notifications: [], audit: [],
      settings: defaultSettings(),
      counters: { loan: 0 }
    };
  }

  // Las cuentas de demostración comparten contraseña; su derivación se
  // calcula una sola vez por sal.
  const seedHashes = {};
  function seedHash(password, salt) {
    const key = salt + '|' + password;
    if (!seedHashes[key]) seedHashes[key] = H.hashPassword(password, salt);
    return seedHashes[key];
  }

  function createInitialDb(options) {
    if (options && options.demo === false) return createEmptyDb();
    const timestamp = H.nowISO();
    const today = H.todayISO();
    const at = function (days, hour) {
      const date = H.fromISODate(H.addDays(today, days));
      date.setHours(hour || 10, 0, 0, 0);
      return date.toISOString();
    };
    const user = function (data, password) {
      return Object.assign({
        role: 'user', type: 'institucional', status: 'activo',
        matricula: null, institution: '', career: '', phone: '',
        idType: '', idNumber: '', address: '', photo: null,
        warnings: [], sanctions: [], suspension: null,
        emailVerified: true, createdAt: timestamp, lastLoginAt: null
      }, data, {
        salt: data.salt,
        passwordHash: seedHash(password, data.salt),
        hashAlg: H.PASSWORD_ALGORITHM,
        hashIterations: H.PASSWORD_ITERATIONS
      });
    };

    const users = [
      user({
        id: 'usr_admin', name: 'Alicia Mendoza', email: 'admin@biblioup.mx',
        role: 'admin', type: 'institucional', matricula: 'ADMIN-001',
        career: 'Coordinación de biblioteca', salt: 'demo-admin'
      }, '123456'),
      user({
        id: 'usr_jesus', name: 'Jesús Pérez', email: 'estudiante@uas.edu.mx',
        type: 'institucional', matricula: '2115164-4',
        career: 'Ingeniería de Software', phone: '667 123 4567', salt: 'demo-jesus'
      }, '123456'),
      user({
        id: 'usr_mariana', name: 'Mariana Ruiz', email: 'mariana@correo.mx',
        type: 'externa', matricula: 'ITV-2024-118',
        institution: 'Instituto Tecnológico del Valle',
        career: 'Ingeniería en Sistemas', phone: '667 555 0192',
        salt: 'demo-mariana'
      }, '123456'),
      user({
        id: 'usr_tomas', name: 'Tomás Ibarra', email: 'tomas@correo.mx',
        type: 'visitante', idType: 'INE', idNumber: '1234567890123',
        address: 'Culiacán, Sinaloa', phone: '667 444 2210',
        salt: 'demo-tomas'
      }, '123456'),
      user({
        id: 'usr_diego', name: 'Diego Salas', email: 'diego@correo.mx',
        type: 'institucional', matricula: '2210455-2',
        career: 'Contaduría', phone: '667 333 8871',
        salt: 'demo-diego',
        status: 'suspendido',
        warnings: [
          { id: 'warn_seed_1', reason: 'Devolución fuera de plazo', message: 'Aviso 1 de 3. El préstamo de «Código limpio» no se devolvió en la fecha comprometida.', createdAt: at(-27, 9), by: 'Sistema', loanId: 'loan_seed_6', revokedAt: null, revokedReason: null },
          { id: 'warn_seed_2', reason: 'Devolución fuera de plazo', message: 'Aviso 2 de 3. El préstamo de «Código limpio» sigue sin devolverse.', createdAt: at(-20, 9), by: 'Sistema', loanId: 'loan_seed_6', revokedAt: null, revokedReason: null },
          { id: 'warn_seed_3', reason: 'Devolución fuera de plazo', message: 'Aviso 3 de 3. Se alcanzó el límite de avisos y la cuenta quedó suspendida.', createdAt: at(-13, 9), by: 'Sistema', loanId: 'loan_seed_6', revokedAt: null, revokedReason: null }
        ],
        suspension: {
          id: 'susp_seed_1', cause: 'libro', reason: 'No devolver un libro',
          note: 'Cuenta suspendida automáticamente al acumular tres advertencias. El ejemplar sigue pendiente de devolución.',
          at: at(-13, 9), by: 'Sistema', resolved: false
        },
        sanctions: [{
          id: 'susp_seed_1', cause: 'libro', reason: 'No devolver un libro',
          note: 'Suspensión automática por acumulación de advertencias.',
          at: at(-13, 9), by: 'Sistema', resolvedAt: null, resolvedBy: null, resolution: null
        }]
      }, '123456')
    ];

    const loans = [
      {
        id: 'loan_seed_1', code: 'SOL-0001', bookId: 'book_3', userId: 'usr_jesus',
        status: 'entregado', requestedAt: at(-27, 11), pickupDate: H.addDays(today, -25),
        dueDate: H.addDays(today, -5), approvedAt: at(-26, 10), approvedBy: 'usr_admin',
        deliveredAt: at(-25, 11), deliveredBy: 'usr_admin', identityConfirmed: true,
        dueSoonNotified: false, lastReminder: null, warningIssued: false,
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      },
      {
        id: 'loan_seed_2', code: 'SOL-0002', bookId: 'book_1', userId: 'usr_jesus',
        status: 'entregado', requestedAt: at(-6, 12), pickupDate: H.addDays(today, -4),
        dueDate: H.addDays(today, 26), approvedAt: at(-5, 10), approvedBy: 'usr_admin',
        deliveredAt: at(-4, 12), deliveredBy: 'usr_admin', identityConfirmed: true,
        dueSoonNotified: false, lastReminder: null, warningIssued: false,
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      },
      {
        id: 'loan_seed_3', code: 'SOL-0003', bookId: 'book_2', userId: 'usr_jesus',
        status: 'devuelto', requestedAt: at(-52, 9), pickupDate: H.addDays(today, -50),
        dueDate: H.addDays(today, -20), approvedAt: at(-51, 9), approvedBy: 'usr_admin',
        deliveredAt: at(-50, 10), deliveredBy: 'usr_admin', identityConfirmed: true,
        dueSoonNotified: true, lastReminder: null, warningIssued: false,
        returnedAt: at(-22, 17), returnedBy: 'usr_admin', wasLate: false, lateDaysAtReturn: 0
      },
      {
        id: 'loan_seed_4', code: 'SOL-0004', bookId: 'book_8', userId: 'usr_mariana',
        status: 'pendiente', requestedAt: at(-1, 16), pickupDate: H.addDays(today, 1),
        dueDate: H.addDays(today, 29), approvedAt: null, approvedBy: null,
        deliveredAt: null, deliveredBy: null, identityConfirmed: false,
        dueSoonNotified: false, lastReminder: null, warningIssued: false,
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      },
      {
        id: 'loan_seed_5', code: 'SOL-0005', bookId: 'book_11', userId: 'usr_tomas',
        status: 'aprobado', requestedAt: at(-2, 10), pickupDate: today,
        dueDate: H.addDays(today, 30), approvedAt: at(-1, 9), approvedBy: 'usr_admin',
        deliveredAt: null, deliveredBy: null, identityConfirmed: false,
        dueSoonNotified: false, lastReminder: null, warningIssued: false,
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      },
      {
        id: 'loan_seed_6', code: 'SOL-0006', bookId: 'book_5', userId: 'usr_diego',
        status: 'vencido', requestedAt: at(-62, 10), pickupDate: H.addDays(today, -60),
        dueDate: H.addDays(today, -30), approvedAt: at(-61, 10), approvedBy: 'usr_admin',
        deliveredAt: at(-60, 11), deliveredBy: 'usr_admin', identityConfirmed: true,
        dueSoonNotified: true, lastReminder: H.addDays(today, -1), warningIssued: true,
        warningCount: 3, lastWarningDate: H.addDays(today, -13),
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      }
    ];

    const notifications = [
      {
        id: 'notif_seed_1', userId: 'usr_jesus', kind: 'devolucion',
        title: 'Devolución registrada',
        message: 'Registramos la devolución de "Fundamentos de sistemas de bases de datos". Gracias por entregarlo a tiempo.',
        createdAt: at(-22, 17), read: true, loanId: 'loan_seed_3'
      },
      {
        id: 'notif_seed_2', userId: 'usr_admin', kind: 'solicitud',
        title: 'Solicitud pendiente de revisión',
        message: 'Mariana Ruiz solicitó "El nombre de la rosa" para recoger el ' + H.formatDate(H.addDays(today, 1)) + '.',
        createdAt: at(-1, 16), read: false, loanId: 'loan_seed_4'
      },
      {
        id: 'notif_seed_3', userId: 'usr_mariana', kind: 'solicitud',
        title: 'Solicitud recibida',
        message: 'Tu solicitud de "El nombre de la rosa" está pendiente de autorización. Te avisaremos cuando sea revisada.',
        createdAt: at(-1, 16), read: false, loanId: 'loan_seed_4'
      },
      {
        id: 'notif_seed_4', userId: 'usr_tomas', kind: 'aprobacion',
        title: 'Solicitud aprobada',
        message: 'Tu solicitud de "Pensar rápido, pensar despacio" fue aprobada. Preséntate con tu INE para recoger el ejemplar.',
        createdAt: at(-1, 9), read: false, loanId: 'loan_seed_5'
      }
    ];

    const audit = [
      {
        id: 'aud_seed_1', at: at(-61, 10), actorId: 'usr_admin', actorName: 'Alicia Mendoza',
        action: 'préstamo aprobado', entity: 'loan', entityId: 'loan_seed_6',
        detail: 'Solicitud SOL-0006 aprobada para Diego Salas.'
      },
      {
        id: 'aud_seed_2', at: at(-13, 9), actorId: 'system', actorName: 'Sistema',
        action: 'cuenta suspendida', entity: 'user', entityId: 'usr_diego',
        detail: 'Suspensión automática al tercer aviso por el préstamo SOL-0006.'
      },
      {
        id: 'aud_seed_3', at: at(-1, 9), actorId: 'usr_admin', actorName: 'Alicia Mendoza',
        action: 'préstamo aprobado', entity: 'loan', entityId: 'loan_seed_5',
        detail: 'Solicitud SOL-0005 aprobada para Tomás Ibarra.'
      }
    ];

    return {
      version: 3,
      meta: { createdAt: timestamp, updatedAt: timestamp, demo: true },
      users: users,
      books: BOOKS.map(function (book) {
        return Object.assign({}, book, { cover: null, active: true, createdAt: timestamp });
      }),
      loans: loans,
      notifications: notifications,
      audit: audit,
      settings: defaultSettings(),
      counters: { loan: 6 }
    };
  }

  const CATALOG_META = {
    categories: ['Tecnología', 'Literatura', 'Ciencia', 'Historia', 'Psicología', 'Economía', 'Matemáticas'],
    genres: ['Académico', 'Divulgación', 'Ficción'],
    bookStates: ['Disponible', 'Sin ejemplares', 'Archivado']
  };

  const USER_TYPES = {
    institucional: {
      label: 'Alumno de la institución',
      short: 'Alumno institucional',
      description: 'Estudias en la institución. Necesitas una matrícula vigente y tu cuenta será validada por la biblioteca.'
    },
    externa: {
      label: 'Alumno de otra institución',
      short: 'Alumno externo',
      description: 'Estudias en otra institución. Debes presentar tu credencial escolar al recoger cada libro.'
    },
    visitante: {
      label: 'Visitante',
      short: 'Visitante',
      description: 'No perteneces a una institución educativa. Debes presentar una identificación oficial con fotografía.'
    }
  };

  B.data = {
    createInitialDb: createInitialDb,
    createEmptyDb: createEmptyDb,
    defaultSettings: defaultSettings,
    ID_TYPES: ['INE', 'Pasaporte', 'Licencia de conducir'],
    CATALOG_META: CATALOG_META,
    USER_TYPES: USER_TYPES
  };
})(window);
