export type AppLanguage = 'uz' | 'en' | 'ru';

export const SUPPORTED_LANGUAGES: Array<{
  id: AppLanguage;
  shortLabel: string;
  nativeLabel: string;
  subtitle: Record<AppLanguage, string>;
  locale: string;
}> = [
  {
    id: 'uz',
    shortLabel: 'UZ',
    nativeLabel: "O'zbekcha",
    subtitle: {
      uz: 'Asosiy interfeys tili',
      en: 'Uzbek interface',
      ru: 'Узбекский интерфейс',
    },
    locale: 'uz-UZ',
  },
  {
    id: 'en',
    shortLabel: 'EN',
    nativeLabel: 'English',
    subtitle: {
      uz: 'Inglizcha interfeys',
      en: 'English interface',
      ru: 'Английский интерфейс',
    },
    locale: 'en-US',
  },
  {
    id: 'ru',
    shortLabel: 'RU',
    nativeLabel: 'Русский',
    subtitle: {
      uz: 'Ruscha interfeys',
      en: 'Russian interface',
      ru: 'Русский интерфейс',
    },
    locale: 'ru-RU',
  },
];

export function normalizeLang(raw: unknown): AppLanguage {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'en' || val.startsWith('en-')) return 'en';
  if (val === 'ru' || val.startsWith('ru-')) return 'ru';
  return 'uz';
}

export function getLocaleForLang(lang: AppLanguage): string {
  if (lang === 'en') return 'en-US';
  if (lang === 'ru') return 'ru-RU';
  return 'uz-UZ';
}

/**
 * Normalize typographic apostrophes, dashes, and spacing for reliable lookup.
 */
export function normalizeLookupKey(input: string): string {
  return String(input || '')
    .replace(/[\u2018\u2019\u02BB\u02BC\u2032`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonical Uzbek UI string -> { en, ru } dictionary.
 * Covers navigation, login, home KPIs, journal, students, finance, lessons, library,
 * homework, timetable, messenger, ranking, cabinet, classroom reader, AI assistant, and modals.
 */
const RAW_PHRASE_DICT: Record<string, { en: string; ru: string }> = {
  // Brand & Shell
  'Blue': { en: 'Blue', ru: 'Blue' },
  'Blue — Bosh sahifa': { en: 'Blue — Home', ru: 'Blue — Главная' },
  "O'qituvchi ish maydoni": { en: 'Teacher workspace', ru: 'Рабочее пространство' },
  "O'qituvchilar ish maydoni": { en: 'Teachers workspace', ru: 'Рабочее пространство учителей' },
  'Asosiy navigatsiya': { en: 'Main navigation', ru: 'Основная навигация' },
  'Mobil navigatsiya': { en: 'Mobile navigation', ru: 'Мобильная навигация' },
  'Menyuni kengaytirish': { en: 'Expand menu', ru: 'Развернуть меню' },
  "Menyuni yig'ish": { en: 'Collapse menu', ru: 'Свернуть меню' },
  'Kengaytirish': { en: 'Expand', ru: 'Развернуть' },
  "Yig'ish": { en: 'Collapse', ru: 'Свернуть' },
  'Qidiruv': { en: 'Search', ru: 'Поиск' },
  'Qidiruv...': { en: 'Search...', ru: 'Поиск...' },
  'Tezkor qidiruv': { en: 'Quick search', ru: 'Быстрый поиск' },
  'Qidiruvni yopish': { en: 'Close search', ru: 'Закрыть поиск' },
  "Bo'lim yoki guruh...": { en: 'Section or group...', ru: 'Раздел или группа...' },
  'Natija topilmadi': { en: 'No results found', ru: 'Ничего не найдено' },

  // Login & Registration Screen
  'Bitta tizimda hamma imkoniyat.': {
    en: 'Everything you need in one workspace.',
    ru: 'Все возможности в одной системе.',
  },
  "Zamonaviy o'quv markazlarining yagona ish maydoni.": {
    en: 'The unified workspace for modern learning centers.',
    ru: 'Единое рабочее пространство современных учебных центров.',
  },
  "Darslar, jurnal, uyga vazifalar va o'quvchilar natijalarini bir oynada boshqaring.": {
    en: 'Manage lessons, attendance, homework, and student performance from one screen.',
    ru: 'Управляйте уроками, журналом, домашними заданиями и результатами учеников в одном окне.',
  },
  'Hisobga kirish': { en: 'Sign in', ru: 'Вход в аккаунт' },
  'ID raqami va parolingizni kiriting': {
    en: 'Enter your ID number and password',
    ru: 'Введите ваш ID номер и пароль',
  },
  "Davom etish uchun o'qituvchi ID raqami va parolingizni kiriting.": {
    en: 'Enter your teacher ID and password to continue.',
    ru: 'Введите ID учителя и пароль, чтобы продолжить.',
  },
  'ID raqami': { en: 'ID number', ru: 'ID номер' },
  'Parol': { en: 'Password', ru: 'Пароль' },
  'Parolingizni kiriting': { en: 'Enter your password', ru: 'Введите пароль' },
  "Parolni ko'rsatish": { en: 'Show password', ru: 'Показать пароль' },
  'Parolni yashirish': { en: 'Hide password', ru: 'Скрыть пароль' },
  'Kirish': { en: 'Sign in', ru: 'Войти' },
  'Tekshirilmoqda...': { en: 'Verifying...', ru: 'Проверка...' },
  "Ro'yxatdan o'tish": { en: 'Create account', ru: 'Регистрация' },
  "Yangi o'qituvchi hisobini yarating": {
    en: 'Create a new teacher account',
    ru: 'Создайте новый аккаунт учителя',
  },
  "To'liq ism-familiya": { en: 'Full name', ru: 'Имя и фамилия' },
  "Asosiy o'qituvchi": { en: 'Main teacher', ru: 'Основной учитель' },
  "Yordamchi o'qituvchi": { en: 'Support teacher', ru: 'Помощник учителя' },
  'Asosiy ustoz': { en: 'Main teacher', ru: 'Основной учитель' },
  'Yordamchi ustoz': { en: 'Support teacher', ru: 'Помощник учителя' },
  "Hisobingiz yo'qmi?": { en: "Don't have an account?", ru: 'Нет аккаунта?' },
  'Hisobingiz bormi?': { en: 'Already have an account?', ru: 'Уже есть аккаунт?' },
  'Hisob yaratilmoqda...': { en: 'Creating account...', ru: 'Создание аккаунта...' },
  'Hisob muvaffaqiyatli yaratildi': {
    en: 'Account created successfully',
    ru: 'Аккаунт успешно создан',
  },
  'Sizga biriktirilgan ID raqami:': {
    en: 'Your assigned ID number:',
    ru: 'Ваш назначенный ID номер:',
  },
  "Ushbu ID raqamini saqlab qo'ying — keyingi kirishlarda kerak bo'ladi.": {
    en: 'Save this ID number — you will need it for future sign-ins.',
    ru: 'Сохраните этот ID номер — он понадобится для следующих входов.',
  },
  'Nusxalash': { en: 'Copy', ru: 'Копировать' },
  'Kabinetga kirish': { en: 'Enter workspace', ru: 'Перейти в кабинет' },
  'Kirishda muammo bormi? Administratorga murojaat qiling': {
    en: 'Having trouble signing in? Contact your administrator',
    ru: 'Проблемы со входом? Обратитесь к администратору',
  },
  '© 2026 Blue · Barcha huquqlar himoyalangan.': {
    en: '© 2026 Blue · All rights reserved.',
    ru: '© 2026 Blue · Все права защищены.',
  },
  'Yordam': { en: 'Help', ru: 'Помощь' },
  'Kirish yordami': { en: 'Sign-in help', ru: 'Помощь со входом' },
  "ID raqamini qayerdan olaman?": {
    en: 'Where do I get my ID number?',
    ru: 'Где получить мой ID номер?',
  },
  "ID raqamingiz o'quv markazi administratori tomonidan beriladi yoki ro'yxatdan o'tganingizda avtomatik yaratiladi.": {
    en: 'Your ID number is provided by your learning center administrator or generated automatically when you register.',
    ru: 'Ваш ID номер выдаётся администратором учебного центра или создаётся автоматически при регистрации.',
  },
  'Parolni unutdingizmi?': {
    en: 'Forgot your password?',
    ru: 'Забыли пароль?',
  },
  "Parolni tiklash uchun markaz administratori bilan bog'laning — u bir necha soniyada yangi parol belgilab beradi.": {
    en: 'Contact your center administrator to reset your password — they can set a new one in seconds.',
    ru: 'Обратитесь к администратору центра для сброса пароля — он установит новый за несколько секунд.',
  },
  'Yangi xodimlar uchun': {
    en: 'For new staff',
    ru: 'Для новых сотрудников',
  },
  "Agar hali hisobingiz bo'lmasa, \"Ro'yxatdan o'tish\" tugmasi orqali 1 daqiqada yangi hisob ochishingiz mumkin.": {
    en: 'If you do not have an account yet, you can create one in a minute using the "Create account" option.',
    ru: 'Если у вас ещё нет аккаунта, вы можете создать его за минуту через раздел «Регистрация».',
  },
  'Tushunarli': { en: 'Got it', ru: 'Понятно' },
  "ID raqami va parolni to'liq kiriting.": {
    en: 'Please enter both your ID number and password.',
    ru: 'Введите ID номер и пароль полностью.',
  },
  "ID raqami yoki parol noto'g'ri.": {
    en: 'Invalid ID number or password.',
    ru: 'Неверный ID номер или пароль.',
  },
  'Tizimga kirishda xatolik yuz berdi.': {
    en: 'An error occurred while signing in.',
    ru: 'Произошла ошибка при входе в систему.',
  },
  'Profilingizni tanlang.': { en: 'Select your profile.', ru: 'Выберите профиль.' },

  // Error Boundary
  'Kutilmagan xatolik yuz berdi': {
    en: 'An unexpected error occurred',
    ru: 'Произошла непредвиденная ошибка',
  },
  'Sahifani ochishda xatolik yuz berdi': {
    en: 'Could not load this page',
    ru: 'Не удалось открыть страницу',
  },
  'Iltimos, sahifani qayta yuklang yoki bosh sahifaga qayting.': {
    en: 'Please reload the page or return to the home screen.',
    ru: 'Пожалуйста, перезагрузите страницу или вернитесь на главную.',
  },
  'Qayta yuklash': { en: 'Reload', ru: 'Перезагрузить' },

  // Sidebar Sections & Navigation Items
  'Asosiy': { en: 'Main', ru: 'Основное' },
  'ASOSIY': { en: 'MAIN', ru: 'ОСНОВНОЕ' },
  'GURUHLARIM': { en: 'MY GROUPS', ru: 'МОИ ГРУППЫ' },
  'Guruhlarim': { en: 'My Groups', ru: 'Мои группы' },
  "O'QUV JARAYONI": { en: 'TEACHING', ru: 'УЧЕБНЫЙ ПРОЦЕСС' },
  "O'quv jarayoni": { en: 'Teaching', ru: 'Учебный процесс' },
  'BOSHQARUV': { en: 'MANAGEMENT', ru: 'УПРАВЛЕНИЕ' },
  'Boshqaruv': { en: 'Management', ru: 'Управление' },
  'JONLI': { en: 'LIVE', ru: 'ЭФИР' },
  'Xavf': { en: 'At Risk', ru: 'Риск' },
  'Profil menyusi': { en: 'Profile menu', ru: 'Меню профиля' },
  "Guruhlar yo'q": { en: 'No groups', ru: 'Нет групп' },
  "Guruhlar ro'yxatini ochish yoki yopish": {
    en: 'Expand or collapse groups',
    ru: 'Развернуть или свернуть группы',
  },
  "Ta'lim va ish maydoni": { en: 'Teaching & Workspace', ru: 'Обучение и работа' },
  "TA'LIM VA ISH MAYDONI": { en: 'TEACHING & WORKSPACE', ru: 'ОБУЧЕНИЕ И РАБОТА' },
  'Bosh sahifa': { en: 'Home', ru: 'Главная' },
  'Jurnal': { en: 'Journal', ru: 'Журнал' },
  "O'quvchilar": { en: 'Students', ru: 'Ученики' },
  'Guruhlar': { en: 'Groups', ru: 'Группы' },
  "Barcha o'quvchilar": { en: 'All Students', ru: 'Все ученики' },
  "A'lochilar": { en: 'Top Students', ru: 'Отличники' },
  'Moliya': { en: 'Finance', ru: 'Финансы' },
  'MOLIYA': { en: 'FINANCE', ru: 'ФИНАНСЫ' },
  "To'laganlar": { en: 'Paid', ru: 'Оплатившие' },
  'Qarzdorlar': { en: 'Debtors', ru: 'Должники' },
  'Oylik daromad': { en: 'Monthly Income', ru: 'Месячный доход' },
  'Darslarim': { en: 'My Lessons', ru: 'Мои уроки' },
  'Darslar': { en: 'Lessons', ru: 'Уроки' },
  'Kutubxona': { en: 'Library', ru: 'Библиотека' },
  'Uyga vazifalar': { en: 'Homework', ru: 'Домашние задания' },
  'Dars jadvali': { en: 'Timetable', ru: 'Расписание' },
  'Xabarlar': { en: 'Messages', ru: 'Сообщения' },
  'Chat': { en: 'Chat', ru: 'Чат' },
  'Reyting': { en: 'Ranking', ru: 'Рейтинг' },
  'Bildirishnomalar': { en: 'Notifications', ru: 'Уведомления' },
  'Kabinet': { en: 'Cabinet', ru: 'Кабинет' },
  'Shaxsiy kabinet': { en: 'Personal Cabinet', ru: 'Личный кабинет' },
  'Tungi rejim': { en: 'Dark mode', ru: 'Тёмная тема' },
  'Kunduzgi rejim': { en: 'Light mode', ru: 'Светлая тема' },
  'Kun': { en: 'Light', ru: 'День' },
  'Tun': { en: 'Dark', ru: 'Ночь' },
  'Kunduzgi': { en: 'Light', ru: 'Светлая' },
  'Tungi': { en: 'Dark', ru: 'Тёмная' },
  "Yorug' va tiniq fon": { en: 'Bright and crisp theme', ru: 'Светлая и чёткая тема' },
  "Ko'zga qulay qorong'i rejim": { en: 'Eye-friendly dark theme', ru: 'Комфортная тёмная тема' },
  'Tark etish': { en: 'Log out', ru: 'Выйти' },
  'Tizimdan chiqish': { en: 'Sign out', ru: 'Выйти из системы' },

  // Header & Banners
  'Yordamchi': { en: 'Assistant', ru: 'Помощник' },
  'Ustoz yordamchisi': { en: 'Teacher Assistant', ru: 'Помощник учителя' },
  'Blue AI Yordamchi': { en: 'Blue AI Assistant', ru: 'Blue ИИ-помощник' },
  'Summani yashirish': { en: 'Hide amounts', ru: 'Скрыть суммы' },
  'Maxfiylik rejimi': { en: 'Privacy mode', ru: 'Режим приватности' },
  'Bonus tangalar': { en: 'Bonus coins', ru: 'Бонусные монеты' },
  'Bonus tangalar:': { en: 'Bonus coins:', ru: 'Бонусные монеты:' },
  "O'qituvchi": { en: 'Teacher', ru: 'Учитель' },
  'Jonli': { en: 'Live', ru: 'В эфире' },
  'Hozir': { en: 'Now', ru: 'Сейчас' },
  'Eng yaqin': { en: 'Next up', ru: 'Ближайший' },
  'Dars jonli ketmoqda': { en: 'Lesson is live', ru: 'Урок идёт сейчас' },
  'Har bir dars boshlanishidan 10 daqiqa oldin bildirishnoma yuborilsinmi?': {
    en: 'Send a reminder 10 minutes before each lesson starts?',
    ru: 'Отправлять уведомление за 10 минут до начала каждого урока?',
  },
  'Yoqish': { en: 'Enable', ru: 'Включить' },
  'Yangi bildirishnoma': { en: 'New notification', ru: 'Новое уведомление' },
  "Ko'rish": { en: 'View', ru: 'Открыть' },
  "Ko'rish →": { en: 'View →', ru: 'Открыть →' },
  'Barcha xabarnomalar': { en: 'All notifications', ru: 'Все уведомления' },
  'Tezkor xabarlar': { en: 'Quick messages', ru: 'Быстрые сообщения' },
  "So'nggi suhbatlar": { en: 'Recent conversations', ru: 'Недавние чаты' },
  "Hozircha faol suhbatlar yo'q": { en: 'No active chats yet', ru: 'Пока нет активных чатов' },
  'Yangi xabar': { en: 'New message', ru: 'Новое сообщение' },
  'Orqaga': { en: 'Back', ru: 'Назад' },
  'Yopish': { en: 'Close', ru: 'Закрыть' },
  'Chiqish': { en: 'Exit', ru: 'Выход' },
  'Ilova tili': { en: 'App language', ru: 'Язык приложения' },
  'Tizim tili': { en: 'System language', ru: 'Язык системы' },
  'Til': { en: 'Language', ru: 'Язык' },

  // Breadcrumb composite titles
  "O'quvchilar • Barcha o'quvchilar": {
    en: 'Students • All Students',
    ru: 'Ученики • Все ученики',
  },
  "O'quvchilar • A'lochilar": {
    en: 'Students • Top Students',
    ru: 'Ученики • Отличники',
  },
  "Moliya • To'laganlar": { en: 'Finance • Paid', ru: 'Финансы • Оплатившие' },
  'Moliya • Qarzdorlar': { en: 'Finance • Debtors', ru: 'Финансы • Должники' },
  'Moliya • Oylik daromad': { en: 'Finance • Monthly Income', ru: 'Финансы • Месячный доход' },

  // Cabinet Screen (Mobile & Desktop)
  "MENING MA'LUMOTLARIM": { en: 'MY DETAILS', ru: 'МОИ ДАННЫЕ' },
  'SOZLAMALAR': { en: 'SETTINGS', ru: 'НАСТРОЙКИ' },
  "BO'LIMLAR": { en: 'SECTIONS', ru: 'РАЗДЕЛЫ' },
  'Shaxsiyat': { en: 'Profile', ru: 'Профиль' },
  'Ijtimoiy sahifalarim': { en: 'Social links', ru: 'Мои соцсети' },
  "Ko'rinish": { en: 'Appearance', ru: 'Оформление' },
  'Filial': { en: 'Branch', ru: 'Филиал' },
  'Asosiy filial': { en: 'Main branch', ru: 'Главный филиал' },
  'Parolni yangilash': { en: 'Change password', ru: 'Изменить пароль' },
  'Ish haqi, karta va bonuslar': {
    en: 'Salary, cards & bonuses',
    ru: 'Зарплата, карты и бонусы',
  },
  'Ish haqi, bonus va jarimalar': {
    en: 'Salary, bonuses & penalties',
    ru: 'Зарплата, бонусы и штрафы',
  },
  "To'lovlar va qarzdorlar": { en: 'Payments & debtors', ru: 'Оплаты и должники' },
  'Umumiy sozlamalar': { en: 'General settings', ru: 'Общие настройки' },
  'Sozlamalar': { en: 'Settings', ru: 'Настройки' },
  'Interfeys mavzusi': { en: 'Interface theme', ru: 'Тема интерфейса' },
  'Asosiy karta': { en: 'Primary card', ru: 'Основная карта' },
  "Yangi karta qo'shish": { en: 'Add new card', ru: 'Добавить карту' },
  "Kartani o'zgartirish": { en: 'Change card', ru: 'Изменить карту' },
  'Karta nomi:': { en: 'Card label:', ru: 'Название карты:' },
  '16 xonali karta raqami (faqat raqam):': {
    en: '16-digit card number (digits only):',
    ru: '16-значный номер карты (только цифры):',
  },
  'Darhol asosiy karta sifatida belgilash': {
    en: 'Set as primary card immediately',
    ru: 'Сразу сделать основной картой',
  },
  'Joriy parol': { en: 'Current password', ru: 'Текущий пароль' },
  'Joriy parol...': { en: 'Current password...', ru: 'Текущий пароль...' },
  'Amaldagi parolingiz': { en: 'Your current password', ru: 'Ваш текущий пароль' },
  'Yangi parol': { en: 'New password', ru: 'Новый пароль' },
  'Yangi parol (kamida 6 belgi)...': {
    en: 'New password (min 6 chars)...',
    ru: 'Новый пароль (минимум 6 символов)...',
  },
  'Yangi parolni tasdiqlang': { en: 'Confirm new password', ru: 'Подтвердите новый пароль' },
  'Yangi parolni qayta yozing': { en: 'Re-enter new password', ru: 'Повторите новый пароль' },
  'Kamida 6 ta belgi': { en: 'At least 6 characters', ru: 'Минимум 6 символов' },
  'Profil': { en: 'Profile', ru: 'Профиль' },
  'Profil rasmini yangilash': { en: 'Update profile photo', ru: 'Обновить фото профиля' },
  'Telefon raqam': { en: 'Phone number', ru: 'Номер телефона' },
  'Telefon raqami': { en: 'Phone number', ru: 'Номер телефона' },
  'Telefon raqam:': { en: 'Phone number:', ru: 'Номер телефона:' },
  'Telegram username': { en: 'Telegram username', ru: 'Имя пользователя Telegram' },
  'Telegram:': { en: 'Telegram:', ru: 'Telegram:' },
  "Telegramga o'tish": { en: 'Open Telegram', ru: 'Открыть в Telegram' },
  'Lavozim': { en: 'Position', ru: 'Должность' },
  "Ma'muriyat belgilaydi": { en: 'Assigned by administration', ru: 'Назначается администрацией' },
  'Darsdan oldin ogohlantirish:': {
    en: 'Remind before lesson:',
    ru: 'Напоминать до урока:',
  },
  'Dars ogohlantirishlarini yoqish': {
    en: 'Enable lesson alerts',
    ru: 'Включить уведомления об уроках',
  },
  'Saqlash': { en: 'Save', ru: 'Сохранить' },
  'Saqlanmoqda...': { en: 'Saving...', ru: 'Сохранение...' },
  'Bekor qilish': { en: 'Cancel', ru: 'Отмена' },
  'Tahrirlash': { en: 'Edit', ru: 'Редактировать' },
  "O'chirish": { en: 'Delete', ru: 'Удалить' },
  'Yangilash': { en: 'Refresh', ru: 'Обновить' },
  'Tasdiqlash': { en: 'Confirm', ru: 'Подтвердить' },
  "Qo'shish": { en: 'Add', ru: 'Добавить' },
  'Yaratish': { en: 'Create', ru: 'Создать' },
  'Yuborish': { en: 'Send', ru: 'Отправить' },
  'Yuborilmoqda...': { en: 'Sending...', ru: 'Отправка...' },
  'Yuklanmoqda...': { en: 'Loading...', ru: 'Загрузка...' },
  'Qayta urinish': { en: 'Retry', ru: 'Повторить' },
  'Qayta boshlash': { en: 'Restart', ru: 'Начать заново' },
  'Davom etish': { en: 'Continue', ru: 'Продолжить' },
  'Tanlash': { en: 'Select', ru: 'Выбрать' },
  'Barchasi': { en: 'All', ru: 'Все' },
  'Nusxa olish': { en: 'Copy', ru: 'Копировать' },
  'Nusxalandi': { en: 'Copied', ru: 'Скопировано' },
  'Nusxa olish uchun bosing': { en: 'Click to copy', ru: 'Нажмите, чтобы скопировать' },
  'Ulashish': { en: 'Share', ru: 'Поделиться' },
  'Yuklab olish': { en: 'Download', ru: 'Скачать' },
  'Ochish': { en: 'Open', ru: 'Открыть' },
  'Tozalash': { en: 'Clear', ru: 'Очистить' },
  'Boshlash': { en: 'Start', ru: 'Начать' },
  "To'xtatish": { en: 'Stop', ru: 'Остановить' },
  'Pauza': { en: 'Pause', ru: 'Пауза' },

  // Home Screen & KPI Cards
  "Jami o'quvchilar": { en: 'Total Students', ru: 'Всего учеников' },
  'Sinov darsidagilar': { en: 'Trial Students', ru: 'На пробном уроке' },
  'Xavf guruhi': { en: 'At Risk', ru: 'Группа риска' },
  'Kelmaganlar': { en: 'Absent', ru: 'Отсутствующие' },
  'Red list': { en: 'Red List', ru: 'Красный список' },
  'Barcha faol guruhlar': { en: 'All active groups', ru: 'Все активные группы' },
  "O'quvchilar ro'yxati": { en: 'Students list', ru: 'Список учеников' },
  'Sinov jarayonida': { en: 'In trial period', ru: 'На пробном периоде' },
  "Yangi sinov yo'q": { en: 'No new trials', ru: 'Новых пробных нет' },
  'Yuqori natijali': { en: 'High performers', ru: 'Высокие результаты' },
  'Maqsad sari': { en: 'On track', ru: 'На пути к цели' },
  "Alohida e'tibor": { en: 'Needs attention', ru: 'Требует внимания' },
  'Xavf kuzatilmadi': { en: 'No risks detected', ru: 'Рисков нет' },
  "Bugungi yo'qlama": { en: "Today's absences", ru: 'Сегодняшняя явка' },
  'Barchasi darsda': { en: 'Everyone present', ru: 'Все на уроке' },
  "Ko'mak darsi kerak": { en: 'Needs support lesson', ru: 'Нужен доп. урок' },
  'Nazorat tinch': { en: 'All clear', ru: 'Всё спокойно' },
  "To'lov kutilmoqda": { en: 'Payment pending', ru: 'Ожидается оплата' },
  "Qarzdorlik yo'q": { en: 'No debt', ru: 'Задолженности нет' },
  'Bugungi darslarim': { en: "Today's Lessons", ru: 'Мои уроки сегодня' },
  'Bugungi dars': { en: "Today's Lesson", ru: 'Сегодняшний урок' },
  'Bugungi darsni ochish': { en: "Open today's lesson", ru: 'Открыть сегодняшний урок' },
  'Bugungi davomat': { en: "Today's Attendance", ru: 'Посещаемость сегодня' },
  'Bugungi davomat:': { en: "Today's attendance:", ru: 'Посещаемость сегодня:' },
  'Bugungi sana': { en: "Today's date", ru: 'Сегодняшняя дата' },
  'Bugun': { en: 'Today', ru: 'Сегодня' },
  'Barchasi keldi': { en: 'Mark all present', ru: 'Все пришли' },
  'Keldi': { en: 'Present', ru: 'Пришёл' },
  'Kelmadi': { en: 'Absent', ru: 'Не пришёл' },
  'Kechikdi': { en: 'Late', ru: 'Опоздал' },
  'Kech': { en: 'Late', ru: 'Опоздал' },
  'Davomat': { en: 'Attendance', ru: 'Посещаемость' },
  'Davomat va vazifa intizomi': {
    en: 'Attendance & Homework Discipline',
    ru: 'Посещаемость и выполнение заданий',
  },
  'Faol guruhlar': { en: 'Active groups', ru: 'Активные группы' },
  "Faol o'quvchilar": { en: 'Active students', ru: 'Активные ученики' },
  'Faollik 1–5': { en: 'Activity 1–5', ru: 'Активность 1–5' },
  'Faollik yopilgan': { en: 'Activity locked', ru: 'Активность закрыта' },
  'Hozirgi dars va jadval': { en: 'Current lesson & schedule', ru: 'Текущий урок и расписание' },
  'Jonli dars vaqti': { en: 'Live lesson time', ru: 'Время живого урока' },
  'Joriy mavzu:': { en: 'Current topic:', ru: 'Текущая тема:' },
  'Oldingi unit': { en: 'Previous unit', ru: 'Предыдущий юнит' },
  'Keyingi unit': { en: 'Next unit', ru: 'Следующий юнит' },
  'Oldingi oy': { en: 'Previous month', ru: 'Предыдущий месяц' },
  'Keyingi oy': { en: 'Next month', ru: 'Следующий месяц' },
  'Bayram': { en: 'Holiday', ru: 'Праздник' },
  'Bayram / dam olish kuni': { en: 'Holiday / day off', ru: 'Праздник / выходной' },
  "Jurnalga o'tish": { en: 'Open Journal', ru: 'Перейти в журнал' },
  'Dars taxtasi': { en: 'Lesson board', ru: 'Доска урока' },
  'Guruh ochish': { en: 'Create group', ru: 'Создать группу' },
  'Yangi guruh ochish': { en: 'Create new group', ru: 'Создать новую группу' },
  "Guruh o'zlashtirishi": { en: 'Group mastery', ru: 'Успеваемость группы' },
  "Guruhlar o'zlashtirish dinamikasi": {
    en: 'Group performance trends',
    ru: 'Динамика успеваемости групп',
  },
  'Guruhlar jadvali filtri': { en: 'Group schedule filter', ru: 'Фильтр расписания групп' },
  "O'zlashtirish": { en: 'Mastery', ru: 'Успеваемость' },
  "O'zlashtirish va davomat": { en: 'Mastery & Attendance', ru: 'Успеваемость и посещаемость' },
  "5 ta ko'nikma bo'yicha o'zlashtirish": {
    en: 'Mastery across 5 skills',
    ru: 'Успеваемость по 5 навыкам',
  },
  'Grammatika • Qoidalar va zamonlar': {
    en: 'Grammar • Rules & tenses',
    ru: 'Грамматика • Правила и времена',
  },
  "So'z boyligi • Yangi lug'atlar": {
    en: 'Vocabulary • New words',
    ru: 'Словарный запас • Новые слова',
  },
  "O'qib tushunish • Matn tahlili": {
    en: 'Reading • Text comprehension',
    ru: 'Чтение • Понимание текста',
  },
  'Yozma nutq • Insho va xulosa': {
    en: 'Writing • Essays & summaries',
    ru: 'Письмо • Эссе и изложение',
  },
  "Og'zaki nutq • Talaffuz va ravonlik": {
    en: 'Speaking • Pronunciation & fluency',
    ru: 'Говорение • Произношение и беглость',
  },

  // Groups, Students & Finance Screen
  "Guruhlar ro'yxati — kerakli guruhni tanlab, o'quvchilar natijalari va qolgan darslarini ko'ring": {
    en: 'Group list — pick a group to view student progress and remaining lessons',
    ru: 'Список групп — выберите группу, чтобы посмотреть результаты и оставшиеся уроки',
  },
  "To'lovlar to'liq": { en: 'All paid', ru: 'Оплачено полностью' },
  'Barcha guruhlar': { en: 'All groups', ru: 'Все группы' },
  'Guruh': { en: 'Group', ru: 'Группа' },
  'Guruh topilmadi': { en: 'No group found', ru: 'Группа не найдена' },
  'Guruh qidirish': { en: 'Search group', ru: 'Поиск группы' },
  'Guruh nomi yoki daraja...': { en: 'Group name or level...', ru: 'Название группы или уровень...' },
  'Guruh kodi / nomi': { en: 'Group code / name', ru: 'Код / название группы' },
  'Guruh darajasi': { en: 'Group level', ru: 'Уровень группы' },
  'Guruh tushumi': { en: 'Group revenue', ru: 'Доход группы' },
  'Guruh va Dars vaqti': { en: 'Group & Lesson time', ru: 'Группа и время урока' },
  'Guruh va Vaqt:': { en: 'Group & Time:', ru: 'Группа и время:' },
  'Guruh va Xona': { en: 'Group & Room', ru: 'Группа и кабинет' },
  "Guruh va to'lov": { en: 'Group & Payment', ru: 'Группа и оплата' },
  'Guruhdagi oquvchilar': { en: 'Group students', ru: 'Ученики группы' },
  "O'quvchi": { en: 'Student', ru: 'Ученик' },
  "O'quvchi F.I.Sh.": { en: 'Student full name', ru: 'Ф.И.О. ученика' },
  "O'quvchi raqami": { en: 'Student phone', ru: 'Телефон ученика' },
  "O'quvchi topilmadi": { en: 'No student found', ru: 'Ученик не найден' },
  "Qarzdor o'quvchi topilmadi": { en: 'No debtors found', ru: 'Должников не найдено' },
  "Ushbu filter bo'yicha o'quvchi topilmadi": {
    en: 'No students match this filter',
    ru: 'Ученики по этому фильтру не найдены',
  },
  "Yuqori natijali faol o'quvchilar ro'yxati": {
    en: 'List of top-performing active students',
    ru: 'Список активных учеников с высокими результатами',
  },
  "To'lov muddati kelgan va qarzdor o'quvchilar": {
    en: 'Students with due or overdue payments',
    ru: 'Ученики с наступившим сроком оплаты и должники',
  },
  "To'lov": { en: 'Payment', ru: 'Оплата' },
  "To'lov summasi": { en: 'Payment amount', ru: 'Сумма оплаты' },
  "To'langan sana": { en: 'Paid date', ru: 'Дата оплаты' },
  "Oxirgi to'lov:": { en: 'Last payment:', ru: 'Последняя оплата:' },
  "Keyingi to'lov sanasi": { en: 'Next payment date', ru: 'Дата следующей оплаты' },
  'Keyingi muddat': { en: 'Next due date', ru: 'Следующий срок' },
  'Keyingi muddat:': { en: 'Next due:', ru: 'Следующий срок:' },
  'Qarzdorlik': { en: 'Debt', ru: 'Задолженность' },
  "To'lanmagan qarz": { en: 'Unpaid debt', ru: 'Неоплаченный долг' },
  "Oylik to'lov tugagan kun": { en: 'Monthly billing end date', ru: 'Дата окончания оплаты' },
  "Necha kun o'tgan": { en: 'Days overdue', ru: 'Дней просрочки' },
  'Qolgan darslar': { en: 'Remaining lessons', ru: 'Оставшиеся уроки' },
  "O'tilgan va qolgan darslar": { en: 'Completed & remaining lessons', ru: 'Пройдено и осталось уроков' },
  'Qabulxona': { en: 'Reception', ru: 'Ресепшн' },
  'Barchasini qabulxonaga yuborish': {
    en: 'Notify reception about all',
    ru: 'Отправить всех на ресепшн',
  },
  'Reception xabardor qilindi': { en: 'Reception notified', ru: 'Ресепшн уведомлён' },
  "ESHIKDA TO'XTATILSIN": { en: 'HOLD AT ENTRANCE', ru: 'ОСТАНОВИТЬ НА ВХОДЕ' },
  'F.I.Sh.': { en: 'Full name', ru: 'Ф.И.О.' },
  'F.I.Sh.:': { en: 'Full name:', ru: 'Ф.И.О.:' },
  'Aloqa': { en: 'Contact', ru: 'Контакты' },
  'Amal': { en: 'Action', ru: 'Действие' },
  'Amallar': { en: 'Actions', ru: 'Действия' },
  'Holat': { en: 'Status', ru: 'Статус' },
  'Natija': { en: 'Result', ru: 'Результат' },
  'Natija:': { en: 'Result:', ru: 'Результат:' },
  'Telefon qilish': { en: 'Call', ru: 'Позвонить' },
  'Otasi': { en: 'Father', ru: 'Отец' },
  'Otasi ismi': { en: "Father's name", ru: 'Имя отца' },
  'Otasi raqami': { en: "Father's phone", ru: 'Телефон отца' },
  'Onasi': { en: 'Mother', ru: 'Мать' },
  'Onasi ismi': { en: "Mother's name", ru: 'Имя матери' },
  'Onasi raqami': { en: "Mother's phone", ru: 'Телефон матери' },
  'Nazorat': { en: 'Control', ru: 'Контроль' },
  'Nazorat ostiga olish': { en: 'Put under watch', ru: 'Взять под контроль' },
  'Xavf guruhiga belgilash': { en: 'Flag as at risk', ru: 'Отметить в группу риска' },
  "Ko'mak": { en: 'Support', ru: 'Поддержка' },
  "Ko'makka yozish": { en: 'Assign to support', ru: 'Записать на поддержку' },
  'Yordamchi ustozlar': { en: 'Support teachers', ru: 'Учителя-ассистенты' },
  'Yordamchi ustozga biriktirish': {
    en: 'Assign to support teacher',
    ru: 'Закрепить за ассистентом',
  },
  'Tanga': { en: 'Coins', ru: 'Монеты' },
  'Tanga berish': { en: 'Award coins', ru: 'Начислить монеты' },
  "Ro'yxatni ko'rish": { en: 'View list', ru: 'Посмотреть список' },

  // Schedule, Days & Months
  'Har kuni': { en: 'Every day', ru: 'Каждый день' },
  'Har kuni (Du – Sha)': { en: 'Daily (Mon – Sat)', ru: 'Ежедневно (Пн – Сб)' },
  'Har kuni (Dush – Shan)': { en: 'Daily (Mon – Sat)', ru: 'Ежедневно (Пн – Сб)' },
  'Har kuni (Dush–Juma)': { en: 'Weekdays (Mon – Fri)', ru: 'Будни (Пн – Пт)' },
  'Toq kunlar (Du – Chor – Ju)': { en: 'Odd days (Mon – Wed – Fri)', ru: 'Нечётные (Пн – Ср – Пт)' },
  'Toq kunlar (Dush • Chor • Jum)': { en: 'Odd days (Mon • Wed • Fri)', ru: 'Нечётные (Пн • Ср • Пт)' },
  'Juft kunlar (Se – Pay – Sha)': { en: 'Even days (Tue – Thu – Sat)', ru: 'Чётные (Вт – Чт – Сб)' },
  'Juft kunlar (Sesh • Pay • Shan)': { en: 'Even days (Tue • Thu • Sat)', ru: 'Чётные (Вт • Чт • Сб)' },
  'Dushanba – Chorshanba – Juma': { en: 'Monday – Wednesday – Friday', ru: 'Понедельник – Среда – Пятница' },
  'Dushanba - Chorshanba - Juma': { en: 'Monday – Wednesday – Friday', ru: 'Понедельник – Среда – Пятница' },
  'Seshanba – Payshanba – Shanba': { en: 'Tuesday – Thursday – Saturday', ru: 'Вторник – Четверг – Суббота' },
  'Seshanba - Payshanba - Shanba': { en: 'Tuesday – Thursday – Saturday', ru: 'Вторник – Четверг – Суббота' },
  'Du · Chor · Ju': { en: 'Mon · Wed · Fri', ru: 'Пн · Ср · Пт' },
  'Se · Pay · Sha': { en: 'Tue · Thu · Sat', ru: 'Вт · Чт · Сб' },
  'Dushanba': { en: 'Monday', ru: 'Понедельник' },
  'Seshanba': { en: 'Tuesday', ru: 'Вторник' },
  'Chorshanba': { en: 'Wednesday', ru: 'Среда' },
  'Payshanba': { en: 'Thursday', ru: 'Четверг' },
  'Juma': { en: 'Friday', ru: 'Пятница' },
  'Shanba': { en: 'Saturday', ru: 'Суббота' },
  'Yakshanba': { en: 'Sunday', ru: 'Воскресенье' },
  'Yanvar': { en: 'January', ru: 'Январь' },
  'Fevral': { en: 'February', ru: 'Февраль' },
  'Mart': { en: 'March', ru: 'Март' },
  'Aprel': { en: 'April', ru: 'Апрель' },
  'May': { en: 'May', ru: 'Май' },
  'Iyun': { en: 'June', ru: 'Июнь' },
  'Iyul': { en: 'July', ru: 'Июль' },
  'Avgust': { en: 'August', ru: 'Август' },
  'Sentyabr': { en: 'September', ru: 'Сентябрь' },
  'Oktyabr': { en: 'October', ru: 'Октябрь' },
  'Noyabr': { en: 'November', ru: 'Ноябрь' },
  'Dekabr': { en: 'December', ru: 'Декабрь' },
  'Kun / Vaqt': { en: 'Day / Time', ru: 'День / Время' },
  'Dars kunlari': { en: 'Lesson days', ru: 'Дни уроков' },
  'Dars kunlari tartibi': { en: 'Lesson schedule pattern', ru: 'График дней уроков' },
  'Hafta kunlari:': { en: 'Days of week:', ru: 'Дни недели:' },
  'Dars vaqti': { en: 'Lesson time', ru: 'Время урока' },
  'Dars boshlanish vaqti': { en: 'Lesson start time', ru: 'Время начала урока' },
  'Boshlanish vaqti': { en: 'Start time', ru: 'Время начала' },
  'Tugash vaqti': { en: 'End time', ru: 'Время окончания' },
  'Dars xonasi': { en: 'Classroom', ru: 'Кабинет' },
  'Biriktirilgan xona': { en: 'Assigned room', ru: 'Закреплённый кабинет' },
  'Xona': { en: 'Room', ru: 'Кабинет' },
  'Dars sanasi': { en: 'Lesson date', ru: 'Дата урока' },
  'Dars mavzusi': { en: 'Lesson topic', ru: 'Тема урока' },
  'Davomiyligi': { en: 'Duration', ru: 'Длительность' },

  // My Lessons & Library & Catalog Books
  'Kitoblar': { en: 'Books', ru: 'Книги' },
  'Video darslar': { en: 'Video Lessons', ru: 'Видеоуроки' },
  'Video dars': { en: 'Video Lesson', ru: 'Видеоурок' },
  'Video darslik': { en: 'Video Tutorial', ru: 'Видеоурок' },
  'Testlar': { en: 'Tests', ru: 'Тесты' },
  'Test': { en: 'Test', ru: 'Тест' },
  'Kitob': { en: 'Book', ru: 'Книга' },
  'Kitob:': { en: 'Book:', ru: 'Книга:' },
  "Kitob qo'shish": { en: 'Add Book', ru: 'Добавить книгу' },
  "Material qo'shish": { en: 'Add Material', ru: 'Добавить материал' },
  "Kitob / material qo'shish": { en: 'Add book / material', ru: 'Добавить книгу / материал' },
  'Kitob yuklash': { en: 'Upload book', ru: 'Загрузить книгу' },
  'Kitobni ochish': { en: 'Open book', ru: 'Открыть книгу' },
  "O'qish": { en: 'Read', ru: 'Читать' },
  'Testni ochish': { en: 'Open test', ru: 'Открыть тест' },
  'Test tuzish': { en: 'Create test', ru: 'Создать тест' },
  'Kitobdan test tuzish': { en: 'Create test from book', ru: 'Создать тест по книге' },
  'Studiyada test tuzish': { en: 'Build test in Studio', ru: 'Создать тест в Студии' },
  'Kitob, video, test...': { en: 'Books, videos, tests...', ru: 'Книги, видео, тесты...' },
  'Kitob qidirish': { en: 'Search books', ru: 'Поиск книг' },
  'Kitob nomi...': { en: 'Book title...', ru: 'Название книги...' },
  'Kitob topilmadi': { en: 'Book not found', ru: 'Книга не найдена' },
  'Kutubxonaga qaytish': { en: 'Back to Library', ru: 'Вернуться в библиотеку' },
  'Katalog R2': { en: 'Catalog R2', ru: 'Каталог R2' },
  'Katalog R2 PDF fayllarini boshqarish': {
    en: 'Manage Catalog R2 PDF files',
    ru: 'Управление PDF файлами Каталога R2',
  },
  'Katalog R2 holati': { en: 'Catalog R2 status', ru: 'Статус Каталога R2' },
  'Katalogni yangilash': { en: 'Refresh catalog', ru: 'Обновить каталог' },
  'R2 ga PDF yuklash': { en: 'Upload PDF to R2', ru: 'Загрузить PDF в R2' },
  'Yuklanmagan': { en: 'Not uploaded', ru: 'Не загружено' },
  'Daraja': { en: 'Level', ru: 'Уровень' },
  'Darajasi': { en: 'Level', ru: 'Уровень' },
  "Daraja va Yo'nalish": { en: 'Level & Track', ru: 'Уровень и направление' },
  'Fan': { en: 'Subject', ru: 'Предмет' },
  'Ingliz tili': { en: 'English', ru: 'Английский язык' },
  'Video manzili topilmadi': { en: 'Video URL not found', ru: 'Ссылка на видео не найдена' },
  'Video yuklash': { en: 'Upload video', ru: 'Загрузить видео' },
  'YouTube havolasi *': { en: 'YouTube URL *', ru: 'Ссылка YouTube *' },
  'YouTube videosi tasdiqlandi': { en: 'YouTube video verified', ru: 'Видео YouTube подтверждено' },
  'Fayl tanlash': { en: 'Choose file', ru: 'Выбрать файл' },
  "Asosiy qo'llanma sifatida belgilash": {
    en: 'Mark as primary material',
    ru: 'Отметить как основное пособие',
  },
  "Qo'shilgan": { en: 'Added', ru: 'Добавлено' },
  'Yana kitob': { en: 'Add another book', ru: 'Ещё книгу' },
  'Guruh dars dasturi yuklanmoqda...': {
    en: 'Loading group curriculum...',
    ru: 'Загрузка программы группы...',
  },
  'Qaysi kitobdan o‘tiladi?': { en: 'Which book is used?', ru: 'По какой книге идут уроки?' },
  "Qaysi kitobdan o'tiladi?": { en: 'Which book is used?', ru: 'По какой книге идут уроки?' },
  "Kitobni to'liq ekranda o'qish": {
    en: 'Read book in fullscreen',
    ru: 'Читать книгу на весь экран',
  },
  "To'liq ekranda o'qish": { en: 'Open fullscreen', ru: 'Открыть на весь экран' },
  "To'liq ekranda ko'rish": { en: 'Watch fullscreen', ru: 'Смотреть на весь экран' },
  "To'liq ekranda o'qish / Dars o'tish": {
    en: 'Fullscreen Reader / Teach Lesson',
    ru: 'Полный экран / Провести урок',
  },
  'Mos test va mashq turlari': {
    en: 'Recommended test & exercise types',
    ru: 'Подходящие форматы тестов и упражнений',
  },
  'Tavsiya etilmaydigan formatlar': {
    en: 'Not recommended formats',
    ru: 'Нерекомендуемые форматы',
  },
  'Kitob tahlili va tuzilmasi': {
    en: 'Book analysis & structure',
    ru: 'Анализ и структура книги',
  },
  'Tahlil yuklanmoqda...': { en: 'Loading analysis...', ru: 'Загрузка анализа...' },
  'Javoblar varaqasi': { en: 'Answer sheet', ru: 'Бланк ответов' },
  'Javoblarni tekshirish': { en: 'Check answers', ru: 'Проверить ответы' },
  'Qayta ishlash': { en: 'Try again', ru: 'Пройти заново' },
  'Xatolarni tahlil qilish': { en: 'Analyze mistakes', ru: 'Разобрать ошибки' },
  'Ushbu testda savollar mavjud emas.': {
    en: 'This test has no questions yet.',
    ru: 'В этом тесте пока нет вопросов.',
  },

  // Fullscreen Classroom Reader
  'Eniga': { en: 'Fit Width', ru: 'По ширине' },
  'Eniga moslash': { en: 'Fit to width', ru: 'По ширине' },
  'Sahifa': { en: 'Fit Page', ru: 'Страница' },
  "Sahifaga to'liq moslash": { en: 'Fit entire page', ru: 'По размеру страницы' },
  '1-bet': { en: '1-page', ru: '1 стр.' },
  '2-bet': { en: '2-page', ru: '2 стр.' },
  'Moslash': { en: 'Offset', ru: 'Сдвиг' },
  'Asboblar': { en: 'Tools', ru: 'Инструменты' },
  'Dars asboblari': { en: 'Lesson tools', ru: 'Инструменты урока' },
  'Dars taymeri': { en: 'Lesson timer', ru: 'Таймер урока' },
  "Qo'l": { en: 'Hand', ru: 'Рука' },
  'Marker': { en: 'Highlighter', ru: 'Маркер' },
  'Qalam': { en: 'Pen', ru: 'Ручка' },
  'Lazer': { en: 'Laser', ru: 'Лазер' },
  "O'chirgich": { en: 'Eraser', ru: 'Ластик' },
  'Ingichka': { en: 'Thin', ru: 'Тонкая' },
  "O'rta": { en: 'Medium', ru: 'Средняя' },
  'Qalin': { en: 'Thick', ru: 'Толстая' },
  'Sariq': { en: 'Yellow', ru: 'Жёлтый' },
  'Yashil': { en: 'Green', ru: 'Зелёный' },
  'Pushti': { en: 'Pink', ru: 'Розовый' },
  "Ko'k": { en: 'Blue', ru: 'Синий' },
  'Qizil': { en: 'Red', ru: 'Красный' },
  'Qora': { en: 'Black', ru: 'Чёрный' },
  "To'liq ekran": { en: 'Fullscreen', ru: 'На весь экран' },
  "To'liq ekrandan chiqish": { en: 'Exit fullscreen', ru: 'Выйти из полного экрана' },
  'Kichraytirish': { en: 'Minimize', ru: 'Свернуть' },
  'Kattalashtirish': { en: 'Zoom in', ru: 'Увеличить' },
  'Kichiklashtirish': { en: 'Zoom out', ru: 'Уменьшить' },
  'Oldingi sahifa': { en: 'Previous page', ru: 'Предыдущая страница' },
  'Keyingi sahifa': { en: 'Next page', ru: 'Следующая страница' },
  'Sahifa raqami': { en: 'Page number', ru: 'Номер страницы' },
  'Kitob sahifasi yuklanmoqda...': { en: 'Loading book page...', ru: 'Загрузка страницы книги...' },
  'Sahifa ochilmoqda...': { en: 'Opening page...', ru: 'Открытие страницы...' },
  'Kitob yordamchisi': { en: 'Book Assistant', ru: 'Помощник по книге' },
  'Tushuntirib ber': { en: 'Explain this page', ru: 'Объясни страницу' },
  'Shu betdan test tuz': { en: 'Quiz from this page', ru: 'Тест по странице' },
  '5 daqiqalik mashq': { en: '5-minute drill', ru: '5-минутная разминка' },
  '5 daq sinf mashqi': { en: '5-min class drill', ru: '5-мин упражнение' },
  'Shu bet bo‘yicha sinf sxemasini chizish': {
    en: 'Generate visual diagram for this page',
    ru: 'Создать схему по этой странице',
  },
  "Shu bet bo'yicha sinf sxemasini chizish": {
    en: 'Generate visual diagram for this page',
    ru: 'Создать схему по этой странице',
  },

  // Homework Screen
  'Uyga vazifa': { en: 'Homework', ru: 'Домашнее задание' },
  'Uyga vazifa:': { en: 'Homework:', ru: 'Домашнее задание:' },
  'Uy vazifasi': { en: 'Homework', ru: 'Домашнее задание' },
  'Uy vazifasi:': { en: 'Homework:', ru: 'Домашнее задание:' },
  'Uyga vazifa va eslatma': { en: 'Homework & notes', ru: 'Домашнее задание и заметки' },
  'Birinchi vazifani yaratish': { en: 'Create first assignment', ru: 'Создать первое задание' },
  "Qo'lda vazifa yaratish": { en: 'Create assignment manually', ru: 'Создать задание вручную' },
  'Vazifa bajarganlar': { en: 'Completed', ru: 'Выполнили' },
  'Vazifa bajarmaganlar': { en: 'Not completed', ru: 'Не выполнили' },
  'Vazifalar yuklanmoqda...': { en: 'Loading assignments...', ru: 'Загрузка заданий...' },
  "Vazifalar bo'limiga o'tish": { en: 'Go to Homework', ru: 'Перейти к заданиям' },
  'Vazifa va reyting': { en: 'Homework & Ranking', ru: 'Задания и рейтинг' },
  'Vazifa va natijani tahrirlash': {
    en: 'Edit assignment & score',
    ru: 'Редактировать задание и оценку',
  },
  'Kutilmoqda': { en: 'Pending', ru: 'Ожидает' },
  'Yakunlangan': { en: 'Completed', ru: 'Завершено' },
  'Yuborilgan': { en: 'Submitted', ru: 'Отправлено' },
  'Tekshirish': { en: 'Review', ru: 'Проверить' },
  'Qayta tekshirish': { en: 'Re-check', ru: 'Перепроверить' },
  'Tekshiruv xulosasi': { en: 'Review summary', ru: 'Итог проверки' },
  'Baholanmoqda...': { en: 'Grading...', ru: 'Оценивание...' },
  'Tezkor baholash': { en: 'Quick grading', ru: 'Быстрая оценка' },
  'Urinishlar': { en: 'Attempts', ru: 'Попытки' },
  "O'tish foizi": { en: 'Pass score', ru: 'Проходной балл' },
  'Topshirilgan vaqt': { en: 'Submitted at', ru: 'Время сдачи' },
  'Tugagan sana': { en: 'Due date', ru: 'Срок сдачи' },
  'Vazifa shartini yozing...': {
    en: 'Describe the assignment...',
    ru: 'Опишите условие задания...',
  },
  'ABCD test': { en: 'Multiple Choice', ru: 'Тест ABCD' },
  'Yozma mashq': { en: 'Written Exercise', ru: 'Письменное задание' },
  'Gap tuzish': { en: 'Sentence Building', ru: 'Составление предложений' },
  'Juftlashtirish': { en: 'Matching', ru: 'Сопоставление' },
  'Grammatika': { en: 'Grammar', ru: 'Грамматика' },
  'Xato tuzatish': { en: 'Error Correction', ru: 'Исправление ошибок' },
  'Kompleks vazifa': { en: 'Combined Task', ru: 'Комплексное задание' },
  'Oson': { en: 'Easy', ru: 'Лёгкий' },
  'Oson (Standart)': { en: 'Easy (Standard)', ru: 'Лёгкий (Стандарт)' },
  'Qiyin': { en: 'Hard', ru: 'Сложный' },
  'Qiyin (IELTS)': { en: 'Hard (IELTS)', ru: 'Сложный (IELTS)' },
  "O'quvchining ovozli javobi": {
    en: "Student's voice answer",
    ru: 'Голосовой ответ ученика',
  },
  'Audio tinglash': { en: 'Listen to audio', ru: 'Прослушать аудио' },
  'Tinglash': { en: 'Listen', ru: 'Слушать' },
  "O'qib berish": { en: 'Read aloud', ru: 'Озвучить' },
  'Izoh': { en: 'Comment', ru: 'Комментарий' },
  'Ustoz izohi:': { en: 'Teacher comment:', ru: 'Комментарий учителя:' },
  'Fikr-mulohazalar': { en: 'Feedback', ru: 'Отзывы' },

  // Ranking Screen
  'A Liga • Katta ustozlar': { en: 'League A • Senior Teachers', ru: 'Лига A • Старшие учителя' },
  'B Liga • Asosiy ustozlar': { en: 'League B • Core Teachers', ru: 'Лига B • Основные учителя' },
  "O'rin": { en: 'Rank', ru: 'Место' },
  'Umumiy natija': { en: 'Overall Score', ru: 'Общий результат' },
  'Saralash': { en: 'Sort', ru: 'Сортировка' },
  'Saralash va baholash': { en: 'Ranking & Evaluation', ru: 'Рейтинг и оценка' },

  // Messenger Screen
  'Yangi chat': { en: 'New chat', ru: 'Новый чат' },
  'Oldingi chatlar': { en: 'Previous chats', ru: 'Предыдущие чаты' },
  'Saqlangan xabarlar': { en: 'Saved Messages', ru: 'Избранное' },
  'Shaxsiy xotira va saqlangan xabarlar': {
    en: 'Personal notes & saved messages',
    ru: 'Личные заметки и сохранённые сообщения',
  },
  'Ustoz va xodimlar': { en: 'Teachers & Staff', ru: 'Учителя и сотрудники' },
  "O'qituvchilar": { en: 'Teachers', ru: 'Учителя' },
  'Rahbariyat kirishi': { en: 'Executive Login', ru: 'Вход для руководства' },
  'Guruh yoki foydalanuvchi qidirish...': {
    en: 'Search groups or people...',
    ru: 'Поиск групп или людей...',
  },
  'Chat xabarlari ichidan qidirish...': {
    en: 'Search inside messages...',
    ru: 'Поиск в сообщениях...',
  },
  'Chat ichida qidirish': { en: 'Search in chat', ru: 'Поиск в чате' },
  'Chat menyusi': { en: 'Chat menu', ru: 'Меню чата' },
  'Suhbat menyusi': { en: 'Conversation menu', ru: 'Меню чата' },
  "Chatni o'chirish": { en: 'Delete chat', ru: 'Удалить чат' },
  'Suhbat tarixini tozalash': { en: 'Clear chat history', ru: 'Очистить историю чата' },
  'Suhbat yuklanmoqda...': { en: 'Loading conversation...', ru: 'Загрузка чата...' },
  'Suhbatga qaytish': { en: 'Back to chat', ru: 'Вернуться в чат' },
  'Xabar yozish': { en: 'Write a message', ru: 'Написать сообщение' },
  'Xabar': { en: 'Message', ru: 'Сообщение' },
  'Javob yozish': { en: 'Reply', ru: 'Ответить' },
  'Uzatish': { en: 'Forward', ru: 'Переслать' },
  'Boshqa chatga yuborish': { en: 'Forward to another chat', ru: 'Переслать в другой чат' },
  'Xabarni qadash': { en: 'Pin message', ru: 'Закрепить сообщение' },
  'Qadashdan olish': { en: 'Unpin', ru: 'Открепить' },
  'Xabarlarni tanlash': { en: 'Select messages', ru: 'Выбрать сообщения' },
  'Tanlash rejimidan chiqish': { en: 'Exit selection mode', ru: 'Выйти из режима выбора' },
  "Faqat o'qilmagan chatlar": { en: 'Unread chats only', ru: 'Только непрочитанные' },
  'Chat fon rasmi': { en: 'Chat wallpaper', ru: 'Фон чата' },
  'Fon rasmi yuklash': { en: 'Upload wallpaper', ru: 'Загрузить фон' },
  'Fon rasmini xiralashtirish': { en: 'Blur wallpaper', ru: 'Размыть фон' },
  "Xabar matni o'lchami": { en: 'Message text size', ru: 'Размер текста сообщений' },
  'Rangli mavzu': { en: 'Color theme', ru: 'Цветовая тема' },
  'Ovoz yozilmoqda': { en: 'Recording voice', ru: 'Запись голоса' },
  'Ovozli xabarni yuborish': { en: 'Send voice message', ru: 'Отправить голосовое' },
  'Yuborildi': { en: 'Sent', ru: 'Отправлено' },
  'Yetkazildi': { en: 'Delivered', ru: 'Доставлено' },
  'Yuborilmadi': { en: 'Failed to send', ru: 'Не отправлено' },
  'Yuborilmadi — qayta urinish': { en: 'Failed — tap to retry', ru: 'Ошибка — повторить' },
  'Qayta yuborish': { en: 'Resend', ru: 'Отправить снова' },
  'Rasm yoki video': { en: 'Photo or video', ru: 'Фото или видео' },
  'Hujjat': { en: 'Document', ru: 'Документ' },
  'Havola': { en: 'Link', ru: 'Ссылка' },
  'Barchasini o‘qildi': { en: 'Mark all read', ru: 'Прочитать все' },
  "Barchasini o'qildi": { en: 'Mark all read', ru: 'Прочитать все' },
  'Shaxsiy': { en: 'Personal', ru: 'Личное' },

  // AI Assistant & Common Dialogs
  'Savolingizni yozing...': { en: 'Ask a question...', ru: 'Напишите ваш вопрос...' },
  'Tarixni tozalash': { en: 'Clear history', ru: 'Очистить историю' },
  'Yaxshi javob': { en: 'Good response', ru: 'Хороший ответ' },
  'Javob yoqmadi': { en: 'Bad response', ru: 'Плохой ответ' },
  'Yoqdi': { en: 'Like', ru: 'Нравится' },
  'Yoqmadi': { en: 'Dislike', ru: 'Не нравится' },
  'Muammo haqida xabar berish': { en: 'Report an issue', ru: 'Сообщить о проблеме' },
  "To'g'ri": { en: 'Correct', ru: 'Верно' },
  'Xato': { en: 'Incorrect', ru: 'Ошибка' },
  'Sabab': { en: 'Reason', ru: 'Причина' },
  'Sababni kiriting...': { en: 'Enter reason...', ru: 'Укажите причину...' },
  'Boshqa sabab:': { en: 'Other reason:', ru: 'Другая причина:' },
  'hozir': { en: 'now', ru: 'сейчас' },

  // Cabinet, Earnings & Empty States
  'Bosh sahifaga qaytish': { en: 'Back to Home', ru: 'Вернуться на главную' },
  'Rasm yuklash': { en: 'Upload photo', ru: 'Загрузить фото' },
  'Rasmni almashtirish': { en: 'Change photo', ru: 'Заменить фото' },
  'Rasmni yangilash': { en: 'Update photo', ru: 'Обновить фото' },
  "Ustoz ma'lumotlari": { en: 'Teacher details', ru: 'Данные учителя' },
  "BIS ENGLISH SCHOOL • O'QITUVCHI": {
    en: 'BIS ENGLISH SCHOOL • TEACHER',
    ru: 'BIS ENGLISH SCHOOL • УЧИТЕЛЬ',
  },
  "O'QITUVCHI": { en: 'TEACHER', ru: 'УЧИТЕЛЬ' },
  'Joriy oylik hisoblangan ulush': {
    en: 'Estimated monthly share',
    ru: 'Расчётная доля за месяц',
  },
  "Guruhlarning to'langan jami tushumi": {
    en: 'Total paid group revenue',
    ru: 'Общий оплаченный доход групп',
  },
  "Guruhlarning to'langan jami tushumi:": {
    en: 'Total paid group revenue:',
    ru: 'Общий оплаченный доход групп:',
  },
  'Karta biriktirilmagan': { en: 'No card linked', ru: 'Карта не привязана' },
  'Guruhlar kesimida oylik ulush': {
    en: 'Monthly share by group',
    ru: 'Месячная доля по группам',
  },
  "Guruhlar o'zlashtirish dinamikasi, davomat intizomi va ustozlar reytingi": {
    en: 'Group performance trends, attendance discipline, and teacher rankings',
    ru: 'Динамика успеваемости групп, посещаемость и рейтинг учителей',
  },
  'Guruhning davomat va vazifa intizomi balansi': {
    en: 'Group balance of attendance and homework completion',
    ru: 'Баланс посещаемости и выполнения домашних заданий',
  },
  "Ko'nikma ustiga bosib tegishli o'quvchilar ro'yxatini ko'ring": {
    en: 'Click any skill to view the corresponding students',
    ru: 'Нажмите на навык, чтобы открыть список учеников',
  },
  'Vaqtida qatnashganlar': { en: 'Attended on time', ru: 'Пришли вовремя' },
  'Uy vazifasini bajarganlar': { en: 'Completed homework', ru: 'Выполнили задание' },
  'Dars qoldirganlar': { en: 'Missed lessons', ru: 'Пропустили уроки' },
  'Vaqtida': { en: 'On time', ru: 'Вовремя' },
  'Vazifa': { en: 'Homework', ru: 'Задание' },
  'Guruhlar yuklanmoqda...': { en: 'Loading groups...', ru: 'Загрузка групп...' },
  'Guruhlar yuklanmadi': { en: 'Could not load groups', ru: 'Не удалось загрузить группы' },
  "Hozircha biriktirilgan guruhlar yo'q": {
    en: 'No groups assigned yet',
    ru: 'Пока нет назначенных групп',
  },
  "Ma'lumotlar tayyorlanmoqda, biroz kuting.": {
    en: 'Preparing your workspace, please wait.',
    ru: 'Подготовка данных, пожалуйста, подождите.',
  },
  "Qabulxona yoki Admin sizga guruh biriktirishi bilan bu yerda paydo bo'ladi.": {
    en: 'Groups will appear here as soon as administration assigns them to you.',
    ru: 'Группы появятся здесь, как только администрация закрепит их за вами.',
  },

  // Split React JSX text-node fragments (e.g. `{n} nafar`, `O'rtacha: {avg}%`, `{n} ta faol guruh`)
  'nafar': { en: 'students', ru: 'уч.' },
  "nafar o'quvchi": { en: 'students', ru: 'учеников' },
  "ta o'quvchi": { en: 'students', ru: 'учеников' },
  'ta guruh': { en: 'groups', ru: 'групп' },
  'ta faol guruh': { en: 'active groups', ru: 'активных групп' },
  'ta dars': { en: 'lessons', ru: 'уроков' },
  'ta vazifa': { en: 'assignments', ru: 'заданий' },
  'ta kitob': { en: 'books', ru: 'книг' },
  'ta video': { en: 'videos', ru: 'видео' },
  'ta test': { en: 'tests', ru: 'тестов' },
  'ta savol': { en: 'questions', ru: 'вопросов' },
  'ta bildirishnoma': { en: 'notifications', ru: 'уведомлений' },
  'ta xabarnoma': { en: 'notifications', ru: 'уведомлений' },
  "ta o'qilmagan": { en: 'unread', ru: 'непрочитанных' },
  'ta qarzdor': { en: 'debtors', ru: 'должников' },
  "ta to'lagan": { en: 'paid', ru: 'оплативших' },
  'ta kun': { en: 'days', ru: 'дней' },
  'ta xabar': { en: 'messages', ru: 'сообщений' },
  'ta': { en: 'pcs', ru: 'шт.' },
  'faol': { en: 'active', ru: 'активных' },
  'qarzdor': { en: 'debtors', ru: 'должников' },
  "to'lagan": { en: 'paid', ru: 'оплативших' },
  "O'rtacha:": { en: 'Avg:', ru: 'Среднее:' },
  "O'rtacha": { en: 'Average', ru: 'Среднее' },
  'Jami': { en: 'Total', ru: 'Всего' },
  'Jami:': { en: 'Total:', ru: 'Всего:' },
  'Qolgan:': { en: 'Left:', ru: 'Осталось:' },
  "O'tilgan:": { en: 'Done:', ru: 'Пройдено:' },
  'Davomat:': { en: 'Attendance:', ru: 'Посещаемость:' },
  "so'm": { en: 'UZS', ru: 'сум' },
  'daq': { en: 'min', ru: 'мин' },
  'daqiqa': { en: 'min', ru: 'мин' },
  'ball': { en: 'pts', ru: 'баллов' },

  // Home bento, Notifications drawer, Finance salary, Students & Library labels
  'Bajarganlar': { en: 'Completed', ru: 'Выполнили' },
  'Bajarmaganlar': { en: 'Not completed', ru: 'Не выполнили' },
  'Guruh natijasi': { en: 'Group result', ru: 'Результат группы' },
  "Guruhlar reytingidagi o'rni": { en: 'Group ranking position', ru: 'Место в рейтинге групп' },
  "O'qilmagan": { en: 'Unread', ru: 'Непрочитанные' },
  "Qabulxona / To'lov": { en: 'Reception / Payment', ru: 'Ресепшн / Оплата' },
  'Dars yakunlandi': { en: 'Lesson ended', ru: 'Урок завершён' },
  'Davomat eslatmasi': { en: 'Attendance reminder', ru: 'Напоминание о посещаемости' },
  'Xabarnoma': { en: 'Notification', ru: 'Уведомление' },
  'Guruh chati': { en: 'Group chat', ru: 'Чат группы' },
  "Barcha xabarnomalar o'qilgan": {
    en: 'All notifications read',
    ru: 'Все уведомления прочитаны',
  },
  "Ushbu bo'limda bildirishnomalar yo'q.": {
    en: 'No notifications in this section.',
    ru: 'В этом разделе нет уведомлений.',
  },
  "Dars yakunlandi. Jurnal va davomatni tekshirib qo'yishingiz mumkin.": {
    en: 'Lesson ended. You can review the journal and attendance.',
    ru: 'Урок завершён. Вы можете проверить журнал и посещаемость.',
  },
  'Mening oylik ulushim': { en: 'My monthly share', ru: 'Моя месячная доля' },
  "To'langan tushum": { en: 'Paid revenue', ru: 'Оплаченная выручка' },
  'Ustoz ulushi': { en: 'Teacher share', ru: 'Доля учителя' },
  'Ustoz oylik maoshi': { en: 'Monthly teacher salary', ru: 'Месячная зарплата учителя' },
  "To'langan": { en: 'Paid', ru: 'Оплачено' },
  'Kutilayotgan': { en: 'Expected', ru: 'Ожидается' },
  'Ulush': { en: 'Share', ru: 'Доля' },
  'Qabulxona belgilaydi': { en: 'Set by Reception', ru: 'Назначается ресепшн' },
  'Qabulxona tomonidan belgilanadi': {
    en: 'Managed by Reception',
    ru: 'Устанавливается ресепшн',
  },
  "O'quvchilar ro'yxati, telefon raqamlari, qolgan darslar va o'zlashtirish ko'rsatkichlari": {
    en: 'Students list, phone numbers, remaining lessons, and mastery metrics',
    ru: 'Список учеников, номера телефонов, оставшиеся уроки и показатели успеваемости',
  },
  "O'quvchi ismi yoki raqami...": {
    en: 'Student name or phone...',
    ru: 'Имя или номер ученика...',
  },
  'Barcha darajalar': { en: 'All levels', ru: 'Все уровни' },
  "Rasmni o'chirish": { en: 'Remove photo', ru: 'Удалить фото' },
  'Mavzu biriktirish': { en: 'Merge topic', ru: 'Объединить тему' },
  'Mavzuni birlashtirish': { en: 'Merge topic', ru: 'Объединить тему' },
  'Mavzu birlashgan': { en: 'Topics merged', ru: 'Темы объединены' },
  'Mavzu belgilanmagan': { en: 'Topic not set', ru: 'Тема не указана' },
  'Avto-jadval belgilanmagan': { en: 'Auto-schedule not set', ru: 'Авто-расписание не задано' },
  'Barchasini belgilash': { en: 'Mark all', ru: 'Отметить всех' },
  'Kiritilmagan': { en: 'Not specified', ru: 'Не указано' },
  "Yo'q": { en: 'Absent', ru: 'Нет' },
  "Hozircha o'quvchilar qo'shilmagan": { en: 'No students added yet', ru: 'Ученики пока не добавлены' },
};

// Build normalized lookup table once
const NORMALIZED_DICT = new Map<string, { en: string; ru: string }>();
for (const [uzKey, entry] of Object.entries(RAW_PHRASE_DICT)) {
  NORMALIZED_DICT.set(normalizeLookupKey(uzKey), entry);
}

const MONTH_SHORT_MAP: Record<string, { en: string; ru: string }> = {
  Yan: { en: 'Jan', ru: 'Янв' },
  Fev: { en: 'Feb', ru: 'Фев' },
  Mar: { en: 'Mar', ru: 'Мар' },
  Apr: { en: 'Apr', ru: 'Апр' },
  May: { en: 'May', ru: 'Май' },
  Iyn: { en: 'Jun', ru: 'Июн' },
  Iyl: { en: 'Jul', ru: 'Июл' },
  Avg: { en: 'Aug', ru: 'Авг' },
  Sen: { en: 'Sep', ru: 'Сен' },
  Okt: { en: 'Oct', ru: 'Окт' },
  Noy: { en: 'Nov', ru: 'Ноя' },
  Dek: { en: 'Dec', ru: 'Дек' },
};

function translateAtom(raw: string, lang: AppLanguage): string {
  if (lang === 'uz') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const norm = normalizeLookupKey(trimmed);

  // 1. Exact dictionary match
  const exact = NORMALIZED_DICT.get(norm);
  if (exact) return exact[lang];

  // 2. Dynamic Uzbek UI templates (safe, preserves numbers/IDs/group codes)
  let m: RegExpMatchArray | null;

  // "Jonli · ENG-804"
  if ((m = norm.match(/^Jonli\s*([·•-])\s*(.+)$/))) {
    return `${lang === 'en' ? 'Live' : 'В эфире'} ${m[1]} ${m[2]}`;
  }

  // "O'qituvchi • 202604"
  if ((m = norm.match(/^O'qituvchi\s*([·•-])\s*(.+)$/))) {
    return `${lang === 'en' ? 'Teacher' : 'Учитель'} ${m[1]} ${m[2]}`;
  }

  // "Dars yakunlandi: ENG-804 (90 daqiqa)" or "Dars yakunlandi: ENG-804"
  if ((m = norm.match(/^Dars\s+yakunlandi:\s*(.+)$/i))) {
    const restTranslated = translateCore(m[1].trim(), lang);
    return `${lang === 'en' ? 'Lesson ended' : 'Урок завершён'}: ${restTranslated}`;
  }

  // "ENG-804 guruhi darsi 90 daqiqa davom etdi. O'tilgan: Unit 2 · Keyingi dars: Unit 3. Jurnal va davomatni tekshirib qo'yishingiz mumkin."
  if (
    (m = norm.match(
      /^(.+?)\s+guruhi\s+darsi\s+(\d+)\s+daqiqa\s+davom\s+etdi\.\s*O'tilgan:\s*(.+?)\s*[·•]\s*Keyingi\s+dars:\s*(.+?)\.\s*Jurnal\s+va\s+davomatni\s+tekshirib\s+qo'yishingiz\s+mumkin\.$/i
    ))
  ) {
    return lang === 'en'
      ? `${m[1]} group lesson lasted ${m[2]} min. Covered: ${m[3]} · Next lesson: ${m[4]}. You can review the journal and attendance.`
      : `Урок группы ${m[1]} длился ${m[2]} мин. Пройдено: ${m[3]} · Следующий урок: ${m[4]}. Вы можете проверить журнал и посещаемость.`;
  }

  // "ENG-804 guruhi darsi 90 daqiqa davom etdi."
  if ((m = norm.match(/^(.+?)\s+guruhi\s+darsi\s+(\d+)\s+daqiqa\s+davom\s+etdi\.?$/i))) {
    return lang === 'en'
      ? `${m[1]} group lesson lasted ${m[2]} min.`
      : `Урок группы ${m[1]} длился ${m[2]} мин.`;
  }

  // "ENG-804 darsi jadval bo'yicha avtomatik yakunlandi."
  if ((m = norm.match(/^(.+?)\s+darsi\s+jadval\s+bo'yicha\s+avtomatik\s+yakunlandi\.?$/i))) {
    return lang === 'en'
      ? `${m[1]} lesson ended automatically per schedule.`
      : `Урок ${m[1]} автоматически завершился по расписанию.`;
  }

  // "ENG-804 darsi yakunlandi"
  if ((m = norm.match(/^(.+?)\s+darsi\s+yakunlandi$/i))) {
    return lang === 'en' ? `${m[1]} lesson ended` : `Урок ${m[1]} завершён`;
  }

  // "Jami 29 ta xabarnoma"
  if ((m = norm.match(/^Jami\s+(\d+)\s+ta\s+xabarnoma$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `Total ${n} ${n === 1 ? 'notification' : 'notifications'}`;
    return `Всего ${n} ${pluralRu(n, 'уведомление', 'уведомления', 'уведомлений')}`;
  }

  // "2 ta faol guruh"
  if ((m = norm.match(/^(\d+)\s+ta\s+faol\s+guruh$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} active ${n === 1 ? 'group' : 'groups'}`;
    return `${n} ${pluralRu(n, 'активная группа', 'активные группы', 'активных групп')}`;
  }

  // "2 ta guruh"
  if ((m = norm.match(/^(\d+)\s+ta\s+guruh$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} ${n === 1 ? 'group' : 'groups'}`;
    return `${n} ${pluralRu(n, 'группа', 'группы', 'групп')}`;
  }

  // "Barcha 2 ta guruh bo'yicha haftalik o'sish"
  if ((m = norm.match(/^Barcha\s+(\d+)\s+ta\s+guruh\s+bo'yicha\s+haftalik\s+o'sish$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `Weekly growth across all ${n} ${n === 1 ? 'group' : 'groups'}`;
    return `Недельный рост по всем ${n} группам`;
  }

  // "12 nafar o'quvchi" / "12 ta o'quvchi"
  if ((m = norm.match(/^(\d+)\s+(?:nafar|ta)\s+o'quvchi$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} ${n === 1 ? 'student' : 'students'}`;
    return `${n} ${pluralRu(n, 'ученик', 'ученика', 'учеников')}`;
  }

  // "12 nafar"
  if ((m = norm.match(/^(\d+)\s+nafar$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} ${n === 1 ? 'student' : 'students'}`;
    return `${n} ${pluralRu(n, 'уч.', 'уч.', 'уч.')}`;
  }

  // "3 faol" / "2 qarzdor" / "5 to'lagan"
  if ((m = norm.match(/^(\d+)\s+faol$/i))) {
    return lang === 'en' ? `${m[1]} active` : `${m[1]} активных`;
  }
  if ((m = norm.match(/^(\d+)\s+qarzdor$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} ${n === 1 ? 'debtor' : 'debtors'}`;
    return `${n} ${pluralRu(n, 'должник', 'должника', 'должников')}`;
  }
  if ((m = norm.match(/^(\d+)\s+to'lagan$/i))) {
    return lang === 'en' ? `${m[1]} paid` : `${m[1]} оплативших`;
  }

  // "3 ta o'qilmagan"
  if ((m = norm.match(/^(\d+)\s+ta\s+o'qilmagan$/i))) {
    return lang === 'en' ? `${m[1]} unread` : `${m[1]} непрочитанных`;
  }

  // "5 ta o'qilmagan bildirishnoma"
  if ((m = norm.match(/^(\d+)\s+ta\s+o'qilmagan\s+bildirishnoma$/i))) {
    return lang === 'en'
      ? `${m[1]} unread notifications`
      : `${m[1]} непрочитанных уведомлений`;
  }

  // "/ 0 ta" or "0 / 0 ta"
  if ((m = norm.match(/^(\d+\s*\/\s*\d+)\s+ta$/i))) {
    return lang === 'en' ? `${m[1]}` : `${m[1]} шт.`;
  }
  if ((m = norm.match(/^\/\s*(\d+)\s+ta$/i))) {
    return lang === 'en' ? `/ ${m[1]}` : `/ ${m[1]} шт.`;
  }

  // "5 ta"
  if ((m = norm.match(/^(\d+)\s+ta$/i))) {
    return lang === 'en' ? `${m[1]}` : `${m[1]} шт.`;
  }

  // "Davomat: 0%"
  if ((m = norm.match(/^Davomat:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Attendance' : 'Посещаемость'}: ${m[1]}`;
  }

  // "O'rtacha: 85%"
  if ((m = norm.match(/^O'rtacha:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Avg' : 'Среднее'}: ${m[1]}`;
  }

  // "Jami: 12"
  if ((m = norm.match(/^Jami:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Total' : 'Всего'}: ${m[1]}`;
  }

  // "Ulush +0 so'm" / "Ulush +0 сум" / "Ulush +0 UZS"
  if ((m = norm.match(/^Ulush\s+([+-]?[\d\s.,]+)\s*(so'm|сум|UZS)$/i))) {
    return `${lang === 'en' ? 'Share' : 'Доля'} ${m[1].trim()} ${lang === 'en' ? 'UZS' : 'сум'}`;
  }

  // "15 daq" / "15 daqiqa"
  if ((m = norm.match(/^(\d+)\s+(?:daq|daqiqa)$/i))) {
    return lang === 'en' ? `${m[1]} min` : `${m[1]} мин`;
  }

  // "12-bet" / "12 bet"
  if ((m = norm.match(/^(\d+)(?:-|\s+)bet$/i))) {
    return lang === 'en' ? `p. ${m[1]}` : `стр. ${m[1]}`;
  }

  // "1-xona"
  if ((m = norm.match(/^(\d+)-xona$/i))) {
    return lang === 'en' ? `Room ${m[1]}` : `Кабинет ${m[1]}`;
  }

  // "20 savol"
  if ((m = norm.match(/^(\d+)\s+savol$/i))) {
    const n = Number(m[1]);
    if (lang === 'en') return `${n} ${n === 1 ? 'question' : 'questions'}`;
    return `${n} ${pluralRu(n, 'вопрос', 'вопроса', 'вопросов')}`;
  }

  // "Ustozlar izohlari (3)"
  if ((m = norm.match(/^Ustozlar izohlari\s*\((\d+)\)$/i))) {
    return lang === 'en' ? `Teacher comments (${m[1]})` : `Комментарии учителей (${m[1]})`;
  }

  // "Natija: 8 / 10 · 80%"
  if ((m = norm.match(/^Natija:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Result' : 'Результат'}: ${m[1]}`;
  }

  // "Yukladi: Name"
  if ((m = norm.match(/^Yukladi:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Uploaded by' : 'Загрузил'}: ${m[1]}`;
  }

  // "Hajmi: 12 MB"
  if ((m = norm.match(/^Hajmi:\s*(.+)$/i))) {
    return `${lang === 'en' ? 'Size' : 'Размер'}: ${m[1]}`;
  }

  // "Layk 4"
  if ((m = norm.match(/^Layk\s+(\d+)$/i))) {
    return lang === 'en' ? `Likes ${m[1]}` : `Лайки ${m[1]}`;
  }

  // "1 200 000 so'm"
  if ((m = norm.match(/^([\d\s.,+-]+)\s+so'm$/i))) {
    return `${m[1]} ${lang === 'en' ? 'UZS' : 'сум'}`;
  }

  // "04 Sen", "11 Okt", "04 Noy"
  if ((m = norm.match(/^(\d{1,2})\s+(Yan|Fev|Mar|Apr|May|Iyn|Iyl|Avg|Sen|Okt|Noy|Dek)$/))) {
    const mon = MONTH_SHORT_MAP[m[2]];
    if (mon) return `${m[1]} ${mon[lang]}`;
  }

  // "Dekabr 2026", "Yanvar 2027"
  if (
    (m = norm.match(
      /^(Yanvar|Fevral|Mart|Aprel|May|Iyun|Iyul|Avgust|Sentyabr|Oktyabr|Noyabr|Dekabr)\s+(\d{4})$/i
    ))
  ) {
    const monthTitle = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    const monEntry = NORMALIZED_DICT.get(monthTitle);
    if (monEntry) return `${monEntry[lang]} ${m[2]}`;
  }

  // "Eslatma: 2 ta o'quvchining davomati belgilanmagan (Azizbek Karimov, Madina Rustamova). Esdan chiqib qolmasin!"
  if (
    (m = norm.match(
      /^Eslatma:\s*(\d+)\s+ta\s+o'quvchining\s+davomati\s+belgilanmagan\s*\((.+)\)\.\s*Esdan\s+chiqib\s+qolmasin!$/i
    ))
  ) {
    const n = Number(m[1]);
    const names = m[2].replace(/\s+va\s+yana\s+(\d+)\s+nafar$/i, (_full, extra) =>
      lang === 'en' ? ` and ${extra} more` : ` и ещё ${extra}`
    );
    return lang === 'en'
      ? `Reminder: attendance not marked for ${n} ${n === 1 ? 'student' : 'students'} (${names}). Don't forget!`
      : `Напоминание: не отмечена посещаемость у ${n} уч. (${names}). Не забудьте!`;
  }

  // "ENG-804 kanali" / "Pre-Intermediate kanali"
  if ((m = norm.match(/^(.+)\s+kanali$/i))) {
    return lang === 'en' ? `${m[1]} channel` : `Канал ${m[1]}`;
  }

  // Generic parenthesized suffix: "Bildirishnomalar (24)", "Barchasi (0)",
  // "Mening oylik ulushim (35%)", "To'langan tushum (0 ta o'quvchi)", "Qarzdorlik (0 ta)", "ENG-804 (90 daqiqa)"
  if ((m = norm.match(/^(.+?)\s*\(([^()]+)\)$/))) {
    const outerRaw = m[1].trim();
    const innerRaw = m[2].trim();
    const outerTranslated = translateCore(outerRaw, lang);
    const innerTranslated = translateCore(innerRaw, lang);
    if (outerTranslated !== outerRaw || innerTranslated !== innerRaw) {
      return `${outerTranslated} (${innerTranslated})`;
    }
  }

  return trimmed;
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

function translateCore(core: string, lang: AppLanguage): string {
  // 1. Exact full-string dictionary match wins immediately
  const exactFull = NORMALIZED_DICT.get(normalizeLookupKey(core));
  if (exactFull && lang !== 'uz') return exactFull[lang];

  // 2. For compound UI strings joined by " • " or " · ", translate each segment recursively
  if (/\s[•·]\s/.test(core)) {
    const parts = core.split(/(\s[•·]\s)/);
    let changed = false;
    const translated = parts
      .map((part) => {
        if (/^\s[•·]\s$/.test(part)) return part;
        const next = translateCore(part, lang);
        if (next !== part) changed = true;
        return next;
      })
      .join('');
    if (changed) return translated;
  }

  // 3. Single-segment dynamic template match
  const direct = translateAtom(core, lang);
  if (direct !== core) return direct;

  // 4. Preserve leading/trailing structural decorators created by split React JSX interpolations
  // e.g. "← Bosh sahifaga qaytish", "Barchasi (", "ta o'quvchi)", "ta)", "Ulush +", "faol •", "Joriy oylik hisoblangan ulush •"
  const decoMatch = core.match(
    /^((?:[←→•·—–\-/(]\s*)*)(.+?)((?:\s*[←→•·—–\-/+():])*)$/
  );
  if (decoMatch && (decoMatch[1] || decoMatch[3])) {
    const inner = decoMatch[2].trim();
    if (inner && inner !== core) {
      const innerTranslated = translateCore(inner, lang);
      if (innerTranslated !== inner) {
        return `${decoMatch[1]}${innerTranslated}${decoMatch[3]}`;
      }
    }
  }

  return core;
}

/**
 * Translate any Uzbek UI string (exact, compound separated by " • " / " · ", decorated, or dynamic template)
 * into English or Russian. Preserves leading/trailing whitespace and leaves unknown proper nouns intact.
 */
export function translateUiText(raw: string, lang: AppLanguage): string {
  if (!raw || lang === 'uz') return raw;

  const leadingWs = raw.match(/^\s*/)?.[0] || '';
  const trailingWs = raw.match(/\s*$/)?.[0] || '';
  const core = raw.trim();
  if (!core) return raw;

  const translated = translateCore(core, lang);
  if (translated !== core) {
    return `${leadingWs}${translated}${trailingWs}`;
  }

  return raw;
}

