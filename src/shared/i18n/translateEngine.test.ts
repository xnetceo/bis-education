import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLang,
  getLocaleForLang,
  translateUiText,
} from './translateEngine';

test('normalizeLang resolves uz, en, ru and falls back safely to uz', () => {
  assert.equal(normalizeLang('uz'), 'uz');
  assert.equal(normalizeLang('en'), 'en');
  assert.equal(normalizeLang('en-US'), 'en');
  assert.equal(normalizeLang('ru'), 'ru');
  assert.equal(normalizeLang('ru-RU'), 'ru');
  assert.equal(normalizeLang(''), 'uz');
  assert.equal(normalizeLang(undefined), 'uz');
});

test('getLocaleForLang returns standard BCP-47 locale tags', () => {
  assert.equal(getLocaleForLang('uz'), 'uz-UZ');
  assert.equal(getLocaleForLang('en'), 'en-US');
  assert.equal(getLocaleForLang('ru'), 'ru-RU');
});

test('translateUiText translates core navigation and handles typographic apostrophes', () => {
  assert.equal(translateUiText("O'quvchilar", 'en'), 'Students');
  assert.equal(translateUiText('O’quvchilar', 'ru'), 'Ученики');
  assert.equal(translateUiText("To'laganlar", 'en'), 'Paid');
  assert.equal(translateUiText("To'laganlar", 'ru'), 'Оплатившие');
  assert.equal(translateUiText('Oylik daromad', 'en'), 'Monthly Income');
  assert.equal(translateUiText('Oylik daromad', 'ru'), 'Месячный доход');
  assert.equal(translateUiText('Tark etish', 'en'), 'Log out');
  assert.equal(translateUiText('Tark etish', 'ru'), 'Выйти');
});

test('translateUiText handles dynamic templates and compound bullet labels', () => {
  assert.equal(
    translateUiText("2 ta guruh • 0 nafar o'quvchi", 'en'),
    '2 groups • 0 students'
  );
  assert.equal(
    translateUiText("2 ta guruh • 5 nafar o'quvchi", 'ru'),
    '2 группы • 5 учеников'
  );
  assert.equal(
    translateUiText("O'rtacha: 85% • To'lovlar to'liq", 'en'),
    'Avg: 85% • All paid'
  );
  assert.equal(
    translateUiText("O'rtacha: 85% • To'lovlar to'liq", 'ru'),
    'Среднее: 85% • Оплачено полностью'
  );
  assert.equal(
    translateUiText('Pre-Intermediate • Dushanba – Chorshanba – Juma', 'ru'),
    'Pre-Intermediate • Понедельник – Среда – Пятница'
  );
  assert.equal(translateUiText('Jonli · ENG-804', 'en'), 'Live · ENG-804');
  assert.equal(translateUiText('Jonli · ENG-804', 'ru'), 'В эфире · ENG-804');
  assert.equal(translateUiText("1 250 000 so'm", 'en'), '1 250 000 UZS');
  assert.equal(translateUiText("1 250 000 so'm", 'ru'), '1 250 000 сум');
  assert.equal(translateUiText('15 daq', 'en'), '15 min');
  assert.equal(translateUiText('15 daq', 'ru'), '15 мин');
});

test('translateUiText leaves proper nouns, IDs, group codes, and Uzbek mode intact', () => {
  assert.equal(translateUiText('Xojimatov Xalilulloh', 'en'), 'Xojimatov Xalilulloh');
  assert.equal(translateUiText('Xojimatov Xalilulloh', 'ru'), 'Xojimatov Xalilulloh');
  assert.equal(translateUiText('ENG-804', 'ru'), 'ENG-804');
  assert.equal(translateUiText('New Round-Up 1', 'en'), 'New Round-Up 1');
  assert.equal(translateUiText("  O'quvchilar  ", 'uz'), "  O'quvchilar  ");
  assert.equal(translateUiText("  O'quvchilar  ", 'en'), '  Students  ');
});

test('translateUiText handles split React JSX text-node fragments and decorators', () => {
  assert.equal(translateUiText(' nafar', 'en'), ' students');
  assert.equal(translateUiText(' nafar', 'ru'), ' уч.');
  assert.equal(translateUiText(' ta guruh • ', 'en'), ' groups • ');
  assert.equal(translateUiText(' ta guruh • ', 'ru'), ' групп • ');
  assert.equal(translateUiText(" nafar o'quvchi", 'en'), ' students');
  assert.equal(translateUiText(" nafar o'quvchi", 'ru'), ' учеников');
  assert.equal(translateUiText("O'rtacha: ", 'en'), 'Avg: ');
  assert.equal(translateUiText("O'rtacha: ", 'ru'), 'Среднее: ');
  assert.equal(translateUiText('← Bosh sahifaga qaytish', 'en'), '← Back to Home');
  assert.equal(translateUiText('← Bosh sahifaga qaytish', 'ru'), '← Вернуться на главную');
  assert.equal(translateUiText("O'qituvchi • ", 'ru'), 'Учитель • ');
  assert.equal(
    translateUiText('Joriy oylik hisoblangan ulush • ', 'ru'),
    'Расчётная доля за месяц • '
  );
  assert.equal(translateUiText(' ta faol guruh', 'ru'), ' активных групп');
  assert.equal(translateUiText('Karta biriktirilmagan', 'ru'), 'Карта не привязана');
  assert.equal(translateUiText('Guruhlar kesimida oylik ulush', 'ru'), 'Месячная доля по группам');
});

test('translateUiText covers Home bento, Notifications drawer, Finance salary, Students & Library in RU/EN', () => {
  // Home bento
  assert.equal(translateUiText('Bajarganlar', 'ru'), 'Выполнили');
  assert.equal(translateUiText('Bajarmaganlar', 'ru'), 'Не выполнили');
  assert.equal(translateUiText('Guruh natijasi', 'ru'), 'Результат группы');
  assert.equal(translateUiText('Davomat: 0%', 'ru'), 'Посещаемость: 0%');
  assert.equal(translateUiText('/ 0 ta', 'ru'), '/ 0 шт.');
  assert.equal(translateUiText('ta', 'ru'), 'шт.');

  // Notifications drawer & dynamic lesson-ended notification
  assert.equal(translateUiText('Bildirishnomalar (24)', 'ru'), 'Уведомления (24)');
  assert.equal(translateUiText('Bildirishnomalar (', 'ru'), 'Уведомления (');
  assert.equal(translateUiText('Jami 29 ta xabarnoma', 'ru'), 'Всего 29 уведомлений');
  assert.equal(translateUiText('Jami ', 'ru'), 'Всего ');
  assert.equal(translateUiText(' ta xabarnoma', 'ru'), ' уведомлений');
  assert.equal(translateUiText("O'qilmagan", 'ru'), 'Непрочитанные');
  assert.equal(translateUiText("Qabulxona / To'lov", 'ru'), 'Ресепшн / Оплата');
  assert.equal(translateUiText('Dars yakunlandi', 'ru'), 'Урок завершён');
  assert.equal(translateUiText('Dars yakunlandi: ENG-804 (90 daqiqa)', 'ru'), 'Урок завершён: ENG-804 (90 мин)');
  assert.equal(
    translateUiText(
      "ENG-804 guruhi darsi 90 daqiqa davom etdi. O'tilgan: Unit 2 · Keyingi dars: Unit 3. Jurnal va davomatni tekshirib qo'yishingiz mumkin.",
      'ru'
    ),
    'Урок группы ENG-804 длился 90 мин. Пройдено: Unit 2 · Следующий урок: Unit 3. Вы можете проверить журнал и посещаемость.'
  );
  assert.equal(translateUiText('Guruh chati', 'ru'), 'Чат группы');

  // Finance & Students (full strings + split JSX text nodes)
  assert.equal(translateUiText('Mening oylik ulushim (35%)', 'ru'), 'Моя месячная доля (35%)');
  assert.equal(translateUiText('Mening oylik ulushim (', 'ru'), 'Моя месячная доля (');
  assert.equal(translateUiText("To'langan tushum (0 ta o'quvchi)", 'ru'), 'Оплаченная выручка (0 учеников)');
  assert.equal(translateUiText("To'langan tushum (", 'ru'), 'Оплаченная выручка (');
  assert.equal(translateUiText(" ta o'quvchi)", 'ru'), ' учеников)');
  assert.equal(translateUiText("Qarzdorlik (0 ta) • Ulush +0 so'm", 'ru'), 'Задолженность (0 шт.) • Доля +0 сум');
  assert.equal(translateUiText(' ta) • Ulush +', 'ru'), ' шт.) • Доля +');
  assert.equal(
    translateUiText("O'quvchilar ro'yxati, telefon raqamlari, qolgan darslar va o'zlashtirish ko'rsatkichlari", 'ru'),
    'Список учеников, номера телефонов, оставшиеся уроки и показатели успеваемости'
  );
  assert.equal(translateUiText(" nafar o'quvchi • ", 'ru'), ' учеников • ');
  assert.equal(translateUiText(' faol • ', 'ru'), ' активных • ');
  assert.equal(translateUiText(' qarzdor', 'ru'), ' должников');
  assert.equal(translateUiText('Barchasi (0)', 'ru'), 'Все (0)');
  assert.equal(translateUiText('Barchasi (', 'ru'), 'Все (');
  assert.equal(translateUiText("O'quvchi ismi yoki raqami...", 'ru'), 'Имя или номер ученика...');
  assert.equal(translateUiText('Barcha darajalar', 'ru'), 'Все уровни');
  assert.equal(translateUiText('Qabulxona belgilaydi', 'en'), 'Set by Reception');
  assert.equal(translateUiText('Qabulxona belgilaydi', 'ru'), 'Назначается ресепшн');

  // Home inline Journal widget
  assert.equal(translateUiText('Dekabr 2026', 'ru'), 'Декабрь 2026');
  assert.equal(translateUiText('Dekabr 2026', 'en'), 'December 2026');
  assert.equal(translateUiText('Mavzu biriktirish', 'ru'), 'Прикрепить тему');
  assert.equal(translateUiText('Mavzu biriktirish', 'en'), 'Assign topic');
  assert.equal(translateUiText('Barchasini belgilash', 'ru'), 'Отметить всех');
  assert.equal(translateUiText('Barchasini belgilash', 'en'), 'Mark all');
  assert.equal(translateUiText('Kiritilmagan', 'ru'), 'Не указано');
  assert.equal(translateUiText('Kiritilmagan', 'en'), 'Not specified');
  assert.equal(translateUiText("Yo'q", 'ru'), 'Нет');
  assert.equal(translateUiText("Yo'q", 'en'), 'Absent');
  assert.equal(
    translateUiText(
      "Eslatma: 2 ta o'quvchining davomati belgilanmagan (Azizbek Karimov, Madina Rustamova). Esdan chiqib qolmasin!",
      'ru'
    ),
    'Напоминание: не отмечена посещаемость у 2 уч. (Azizbek Karimov, Madina Rustamova). Не забудьте!'
  );
  assert.equal(
    translateUiText(
      "Eslatma: 5 ta o'quvchining davomati belgilanmagan (A, B, C va yana 2 nafar). Esdan chiqib qolmasin!",
      'en'
    ),
    "Reminder: attendance not marked for 5 students (A, B, C and 2 more). Don't forget!"
  );
  assert.equal(
    translateUiText("Hozircha o'quvchilar qo'shilmagan · 0 nafar o'quvchi", 'ru'),
    'Ученики пока не добавлены · 0 учеников'
  );
  assert.equal(
    translateUiText("Hozircha o'quvchilar qo'shilmagan · 0 nafar o'quvchi", 'en'),
    'No students added yet · 0 students'
  );
});



