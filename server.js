import express from 'express';
import cors from 'cors';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');

function getCurrentSemester() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  // Семестр 1: сентябрь–январь, Семестр 2: февраль–июнь
  // Июль-август — каникулы: считаем как Семестр 1 следующего учебного года (подготовка)
  if (month >= 9) return year + '-1';
  if (month === 1) return (year - 1) + '-1';
  if (month >= 2 && month <= 6) return (year - 1) + '-2';
  // июль-август
  return year + '-1';
}

function getColorLevel(nCount) {
  if (nCount >= 5) return 'red';
  if (nCount >= 3) return 'orange';
  if (nCount >= 1) return 'yellow';
  return 'none';
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', new Date(0).toUTCString());
  next();
});

async function readJSON(file) {
  try {
    const raw = await fs.readFile(path.join(DATA_DIR, file), 'utf-8');
    return JSON.parse(raw);
  } catch { return {}; }
}
async function writeJSON(file, data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, file), JSON.stringify(data, null, 2), 'utf-8');
}
async function ensureFile(file, initial) {
  const exists = await readJSON(file);
  if (Object.keys(exists).length === 0) await writeJSON(file, initial);
}

// === ГАРАНТИРУЕМ НАЛИЧИЕ ВСЕХ ФАЙЛОВ ===
await ensureFile('users.json', { users: [] });
await ensureFile('groups.json', { groups: [] });
await ensureFile('events.json', { events: [] });
await ensureFile('working-lists.json', {});
await ensureFile('official-students.json', {});
await ensureFile('announcements.json', { announcements: [] });
await ensureFile('materials.json', { materials: [] });
await ensureFile('profile-notes.json', { notes: [] });
await ensureFile('templates.json', { templates: [] });
await ensureFile('campus.json', { campus: [] });
await ensureFile('schedule.json', { schedule: {} });
await ensureFile('faculties.json', { faculties: [] });
await ensureFile('gradebooks.json', { gradebooks: {} });
await ensureFile('subjects.json', { subjects: {} });
await ensureFile('dormitories.json', { dormitories: [] });
await ensureFile('links.json', { links: [] });
await ensureFile('teacher-journals.json', { journals: {} });

const SOCIAL_TYPES = [
  { id: 'phone', label: 'Телефон', icon: '📱', color: '#34c759', defaultVisible: 'staff' },
  { id: 'email', label: 'Email', icon: '📧', color: '#007aff', defaultVisible: 'all' },
  { id: 'telegram', label: 'Telegram', icon: '✈️', color: '#0088cc', defaultVisible: 'staff' },
  { id: 'whatsapp', label: 'WhatsApp', icon: '🟢', color: '#25d366', defaultVisible: 'staff' },
  { id: 'vk', label: 'ВКонтакте', icon: '🟦', color: '#0077ff', defaultVisible: 'all' },
  { id: 'ok', label: 'Одноклассники', icon: '🟠', color: '#ee8208', defaultVisible: 'all' },
  { id: 'rutube', label: 'RuTube', icon: '📺', color: '#0f0f0f', defaultVisible: 'all' },
  { id: 'dzen', label: 'Дзен', icon: '🧘', color: '#000000', defaultVisible: 'all' },
  { id: 'github', label: 'GitHub', icon: '🐙', color: '#333333', defaultVisible: 'all' },
  { id: 'website', label: 'Личный сайт', icon: '🌐', color: '#8e8e93', defaultVisible: 'all' },
  { id: 'custom', label: 'Другое', icon: '✏️', color: '#5856d6', defaultVisible: 'all' }
];

const sessions = new Map();
function makeToken() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

async function auth(req, res, next) {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  const userId = sessions.get(token);
  if (!userId) return res.status(401).json({ error: 'Не авторизован' });
  const { users } = await readJSON('users.json');
  const user = (users || []).find(u => u.id === userId);
  if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
  req.user = user;
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Недостаточно прав' });
    next();
  };
}
function safeUserStaff(u) { const { password, ...rest } = u; return rest; }
function safeUserFor(viewer, target) {
  const safe = safeUserStaff(target);
  const isStaff = viewer.role === 'starosta' || viewer.role === 'teacher' || viewer.role === 'curator' || viewer.role === 'admin';
  safe.socials = (target.socials || []).filter(s => {
    if (s.visible === 'private') return false;
    if (s.visible === 'staff') return isStaff;
    if (s.visible === 'all') return true;
    return false; // неизвестное значение — скрываем
  });
  if (viewer.role === 'student') { delete safe.phone; delete safe.telegram; }
  return safe;
}

// === АВТОРИЗАЦИЯ ===
app.post('/api/login', async (req, res) => {
  const { login, password } = req.body;
  const { users } = await readJSON('users.json');
  const user = (users || []).find(u => u.login === login && u.password === password);
  if (!user) return res.status(401).json({ error: 'Неверный логин или пароль' });
  const token = makeToken();
  sessions.set(token, user.id);
  res.json({ token, user: safeUserStaff(user) });
});

app.post('/api/logout', auth, (req, res) => {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  sessions.delete(token);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json(safeUserStaff(req.user)));

app.patch('/api/me', auth, async (req, res) => {
  const { bio, photoUrl, officeHours } = req.body;
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  if (bio !== undefined) users[idx].bio = bio;
  if (photoUrl !== undefined) { users[idx].photoUrl = photoUrl; users[idx].photoSource = photoUrl ? 'local' : 'none'; }
  if (officeHours !== undefined && (users[idx].role === 'teacher' || users[idx].role === 'curator')) users[idx].officeHours = officeHours;
  await writeJSON('users.json', { users });
  res.json(safeUserStaff(users[idx]));
});

app.get('/api/social-types', auth, (req, res) => res.json(SOCIAL_TYPES));

app.post('/api/me/socials', auth, async (req, res) => {
  const { type, value, customLabel, visible } = req.body;
  if (!type || !value) return res.status(400).json({ error: 'Нужны type и value' });
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  if (!users[idx].socials) users[idx].socials = [];
  const socialMeta = SOCIAL_TYPES.find(s => s.id === type);
  const validVisibility = ['all', 'staff', 'private'];
  const chosenVisible = validVisibility.includes(visible)
    ? visible
    : (socialMeta?.defaultVisible || 'all');
  const newSocial = {
    id: 'so' + Date.now(), type,
    label: type === 'custom' ? (customLabel || 'Другое') : (socialMeta?.label || type),
    value: value.trim(),
    visible: chosenVisible,
    createdAt: new Date().toISOString()
  };
  users[idx].socials.push(newSocial);
  if (type === 'phone') users[idx].phone = newSocial.value;
  if (type === 'telegram') users[idx].telegram = newSocial.value;
  await writeJSON('users.json', { users });
  res.json(safeUserStaff(users[idx]));
});

app.patch('/api/me/socials/:socialId', auth, async (req, res) => {
  const { value, visible, customLabel } = req.body;
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  const social = (users[idx].socials || []).find(s => s.id === req.params.socialId);
  if (!social) return res.status(404).json({ error: 'Соцсеть не найдена' });
  if (value !== undefined) social.value = value.trim();
  if (visible !== undefined && ['all', 'staff', 'private'].includes(visible)) social.visible = visible;
  if (customLabel !== undefined && social.type === 'custom') social.label = customLabel;
  if (social.type === 'phone') users[idx].phone = social.value;
  if (social.type === 'telegram') users[idx].telegram = social.value;
  await writeJSON('users.json', { users });
  res.json(safeUserStaff(users[idx]));
});

app.delete('/api/me/socials/:socialId', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  const social = (users[idx].socials || []).find(s => s.id === req.params.socialId);
  if (!social) return res.status(404).json({ error: 'Соцсеть не найдена' });
  users[idx].socials = (users[idx].socials || []).filter(s => s.id !== req.params.socialId);
  if (social.type === 'phone') users[idx].phone = '';
  if (social.type === 'telegram') users[idx].telegram = '';
  await writeJSON('users.json', { users });
  res.json(safeUserStaff(users[idx]));
});

app.get('/api/me/stats', auth, async (req, res) => {
  if (!req.user.group) return res.json({ total: 0, absent: 0, excused: 0, drone: 0, percent: 0 });
  const lists = await readJSON('working-lists.json');
  const list = lists[req.user.group];
  if (!list) return res.json({ total: 0, absent: 0, excused: 0, drone: 0, percent: 0 });
  const student = (list.students || []).find(s => s.userId === req.user.id);
  if (!student) return res.json({ total: 0, absent: 0, excused: 0, drone: 0, percent: 0 });
  const att = student.attendance || {};
  const values = Object.values(att);
  const total = values.length;
  const absent = values.filter(v => v === 'absent').length;
  const excused = values.filter(v => v === 'excused').length;
  const drone = values.filter(v => v === 'drone').length;
  const percent = total ? Math.round(((excused + drone) / total) * 100) : 0;
  res.json({ total, absent, excused, drone, percent });
});

// === ГРУППЫ ===
app.get('/api/groups', auth, async (req, res) => {
  const { groups } = await readJSON('groups.json');
  if (req.user.role === 'teacher' || req.user.role === 'curator') {
    return res.json((groups || []).filter(g => (g.teachers || []).includes(req.user.id)));
  }
  res.json(groups || []);
});

app.get('/api/groups/:code/teachers', auth, async (req, res) => {
  const { groups } = await readJSON('groups.json');
  const { users } = await readJSON('users.json');
  const g = (groups || []).find(x => x.code === req.params.code);
  if (!g) return res.status(404).json({ error: 'Группа не найдена' });
  const teachers = (users || [])
    .filter(u => u.role === 'teacher' && (g.teachers || []).includes(u.id))
    .map(u => safeUserFor(req.user, u));
  res.json(teachers);
});

app.get('/api/groups/:code/birthdays', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  const code = req.params.code;
  const list = (users || []).filter(u => u.group === code && u.birthday)
    .map(u => ({ id: u.id, fullName: u.fullName, birthday: u.birthday }));
  const today = new Date();
  const todayStr = String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  list.sort((a, b) => {
    const ma = a.birthday.slice(5), mb = b.birthday.slice(5);
    const da = ma >= todayStr ? ma : 'z' + ma;
    const db = mb >= todayStr ? mb : 'z' + mb;
    return da.localeCompare(db);
  });
  res.json(list);
});

app.get('/api/faculties', auth, async (req, res) => {
  const data = await readJSON('faculties.json');
  res.json(data?.faculties || []);
});

app.get('/api/starostas', auth, requireRole('starosta', 'teacher', 'curator'), async (req, res) => {
  const { users } = await readJSON('users.json');
  const { groups } = await readJSON('groups.json');
  const facultiesData = await readJSON('faculties.json');
  const faculties = facultiesData?.faculties || [];
  const starostas = (users || []).filter(u => u.role === 'starosta').map(u => {
    const group = (groups || []).find(g => g.code === u.group);
    const faculty = group?.faculty ? faculties.find(f => f.id === group.faculty) : null;
    return {
      id: u.id, fullName: u.fullName, group: u.group, groupName: group?.name || '',
      course: group?.course || null, facultyId: group?.faculty || null,
      facultyName: faculty?.name || 'Не указан', facultyShort: faculty?.shortName || '',
      email: u.email, photoUrl: u.photoUrl || null
    };
  });
  res.json({ starostas, faculties });
});

app.get('/api/groups/:code/official', auth, async (req, res) => {
  const official = await readJSON('official-students.json');
  const list = official[req.params.code];
  if (!list) return res.status(404).json({ error: 'Группа не найдена' });

  const { users } = await readJSON('users.json');
  const enriched = list.map(function(s) {
    const u = s.userId ? (users || []).find(x => x.id === s.userId) : null;
    return { ...s, individualPlan: !!(u && u.individualPlan) };
  });
  res.json(enriched);
});

app.get('/api/groups/:code/working', auth, async (req, res) => {
  const code = req.params.code;
  const isStarosta = req.user.role === 'starosta' && req.user.group === code;
  const isTeacher = (req.user.role === 'teacher' || req.user.role === 'curator') && (req.user.groups || []).includes(code);
  const isStudent = req.user.role === 'student' && req.user.group === code;
  if (!isStarosta && !isTeacher && !isStudent) return res.status(403).json({ error: 'Нет доступа' });
  const lists = await readJSON('working-lists.json');
  const list = lists[code];
  if (!list) return res.status(404).json({ error: 'Список не найден' });
  res.json(list);
});

app.post('/api/groups/:code/working/:studentId/attendance', auth, requireRole('starosta'), async (req, res) => {
  const { code, studentId } = req.params;
  if (req.user.group !== code) return res.status(403).json({ error: 'Это не ваша группа' });
  const { date, status } = req.body;
  if (!date || !['absent', 'excused', 'drone'].includes(status)) return res.status(400).json({ error: 'Некорректные данные' });
  const lists = await readJSON('working-lists.json');
  const student = lists[code]?.students?.find(s => s.id === studentId);
  if (!student) return res.status(404).json({ error: 'Студент не найден' });
  if (!student.attendance) student.attendance = {};
  student.attendance[date] = status;
  await writeJSON('working-lists.json', lists);
  res.json(student);
});

app.delete('/api/groups/:code/working/:studentId/attendance/:date', auth, requireRole('starosta'), async (req, res) => {
  const { code, studentId, date } = req.params;
  if (req.user.group !== code) return res.status(403).json({ error: 'Это не ваша группа' });
  const lists = await readJSON('working-lists.json');
  const student = lists[code]?.students?.find(s => s.id === studentId);
  if (!student) return res.status(404).json({ error: 'Студент не найден' });
  if (student.attendance && student.attendance[date] !== undefined) {
    delete student.attendance[date];
    await writeJSON('working-lists.json', lists);
  }
  res.json(student);
});

app.post('/api/groups/:code/working/bulk-attendance', auth, requireRole('starosta'), async (req, res) => {
  const { code } = req.params;
  if (req.user.group !== code) return res.status(403).json({ error: 'Это не ваша группа' });
  const { date, status } = req.body;
  if (!date || !status) return res.status(400).json({ error: 'Нужны date и status' });
  const lists = await readJSON('working-lists.json');
  const list = lists[code];
  if (!list) return res.status(404).json({ error: 'Список не найден' });
  (list.students || []).forEach(s => { if (!s.attendance) s.attendance = {}; s.attendance[date] = status; });
  await writeJSON('working-lists.json', lists);
  res.json(list);
});

app.get('/api/groups/:code/working/export.csv', auth, requireRole('starosta', 'teacher'), async (req, res) => {
  const { code } = req.params;
  const isStarosta = req.user.role === 'starosta' && req.user.group === code;
  const isTeacher = (req.user.role === 'teacher' || req.user.role === 'curator') && (req.user.groups || []).includes(code);
  if (!isStarosta && !isTeacher) return res.status(403).json({ error: 'Нет доступа' });
  const lists = await readJSON('working-lists.json');
  const list = lists[code];
  if (!list) return res.status(404).json({ error: 'Список не найден' });
  const datesSet = new Set();
  (list.students || []).forEach(s => Object.keys(s.attendance || {}).forEach(d => datesSet.add(d)));
  const dates = [...datesSet].sort();
  const header = ['ФИО', 'Зачётка', ...dates, 'Пропущено'];
  const rows = (list.students || []).map(s => {
    let missed = 0;
    const cells = dates.map(d => {
      const st = s.attendance?.[d];
      if (st === 'absent') missed++;
      return st ? ({ absent: 'Н', excused: 'У', drone: 'С' }[st] || '') : '';
    });
    return [s.fullName, s.zachetka || '', ...cells, String(missed)];
  });
  const csv = [header, ...rows].map(r => r.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="journal-${code}.csv"`);
  res.send('\uFEFF' + csv);
});

// === ХЕЛПЕРЫ РАСПИСАНИЯ ===
function normalizeTeacher(name) {
  return String(name || '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}
function isTeacherMatch(fullName, candidate) {
  const teacherNorm = normalizeTeacher(fullName);
  const tNorm = normalizeTeacher(candidate);
  if (!tNorm) return false;
  if (tNorm === teacherNorm) return true;
  const tp = teacherNorm.split(' ');
  const cp = tNorm.split(' ');
  if (cp[0] !== tp[0]) return false;
  return !cp[1] || !tp[1] || cp[1][0] === tp[1][0];
}
function getWeekNumberForDate(groupSched, dateObj) {
  const start = new Date(groupSched.weekStartDate + 'T00:00:00');
  const diffDays = Math.floor((dateObj - start) / 86400000);
  const weekIndex = Math.floor(diffDays / 7);
  return ((weekIndex % 2) + 2) % 2 + 1;
}
function getLessonsForDate(groupSched, isoDate) {
  if (!groupSched) return [];
  const d = new Date(isoDate + 'T00:00:00');
  const dow = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
  const weekNumber = getWeekNumberForDate(groupSched, d);
  const dayData = (groupSched.weeks?.[String(weekNumber)] || []).find(x => x.day === dow);
  return dayData?.lessons || [];
}

app.get('/api/groups/:code/stats', auth, async (req, res) => {
  const code = req.params.code;
  const isStarosta = req.user.role === 'starosta' && req.user.group === code;
  const isTeacher = (req.user.role === 'teacher' || req.user.role === 'curator') && (req.user.groups || []).includes(code);
  const isStudent = req.user.role === 'student' && req.user.group === code;
  if (!isStarosta && !isTeacher && !isStudent) return res.status(403).json({ error: 'Нет доступа' });

  const lists = await readJSON('working-lists.json');
  const list = lists[code];
  if (!list) return res.status(404).json({ error: 'Список не найден' });

  const schedData = await readJSON('schedule.json');
  const groupSched = schedData?.schedule?.[code];

  function getLessonsCountForDate(isoDate) {
    if (!groupSched) return 1;
    const d = new Date(isoDate + 'T00:00:00');
    const lessons = getLessonsForDate(groupSched, isoDate);
    return lessons.length || 1;
  }

  const students = list.students || [];
  let totalAbsent = 0, totalExcused = 0, totalDrone = 0;
  const perStudent = [];

  students.forEach(function(s) {
    const att = s.attendance || {};
    let absent = 0, excused = 0, drone = 0, total = 0;
    Object.entries(att).forEach(function(v) {
      const lessonsCount = getLessonsCountForDate(v[0]);
      if (v[1] === 'absent') { absent += lessonsCount; total += lessonsCount; }
      else if (v[1] === 'excused') { excused += lessonsCount; total += lessonsCount; }
      else if (v[1] === 'drone') { drone += lessonsCount; total += lessonsCount; }
    });
    totalAbsent += absent; totalExcused += excused; totalDrone += drone;
    const percent = total ? Math.round(((excused + drone) / total) * 100) : 100;
    perStudent.push({ id: s.id, userId: s.userId, fullName: s.fullName, absent, excused, drone, total, percent });
  });

  const totalAll = totalAbsent + totalExcused + totalDrone;
  const groupPercent = totalAll ? Math.round(((totalExcused + totalDrone) / totalAll) * 100) : 100;
  perStudent.sort(function(a, b) { return a.percent - b.percent; });

  res.json({ groupPercent, totals: { absent: totalAbsent, excused: totalExcused, drone: totalDrone }, students: perStudent });
});

// Хелпер: доступ к расписанию группы
async function canViewGroupSchedule(user, code) {
  // Студент/староста — только своя группа
  if (user.role === 'student' || user.role === 'starosta') {
    return user.group === code;
  }
  // Преподаватель/куратор — любая группа (для поиска и просмотра)
  if (user.role === 'teacher' || user.role === 'curator') {
    return true;
  }
  // Админ — любая
  if (user.role === 'admin') {
    return true;
  }
  return false;
}

app.get('/api/groups/:code/schedule', auth, async (req, res) => {
  const code = req.params.code;

  if (!(await canViewGroupSchedule(req.user, code))) {
    return res.status(403).json({ error: 'Нет доступа к расписанию этой группы' });
  }

  const data = await readJSON('schedule.json');
  const groupSchedule = data?.schedule?.[code];
  if (!groupSchedule) {
    return res.status(404).json({ error: 'Расписание для этой группы не загружено' });
  }

  const offset = parseInt(req.query.offset) || 0;
  const now = new Date();
  const currentWeekStart = new Date(now);
  const dow = currentWeekStart.getDay();
  const diff = (dow === 0 ? -6 : 1) - dow;
  currentWeekStart.setDate(currentWeekStart.getDate() + diff);
  currentWeekStart.setHours(0, 0, 0, 0);

  const weekStart = new Date(currentWeekStart);
  weekStart.setDate(weekStart.getDate() + offset * 7);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);

  const weekNumber = getWeekNumberForDate(groupSchedule, weekStart);
  const lessons = groupSchedule.weeks[String(weekNumber)] || [];

  res.json({
    group: code,
    weekNumber,
    offset,
    weekStartDate: weekStart.toISOString().slice(0, 10),
    weekEndDate: weekEnd.toISOString().slice(0, 10),
    days: lessons,
    availableWeeks: [1, 2]
  });
});

app.get('/api/groups/:code/events', auth, async (req, res) => {
  const { events } = await readJSON('events.json');
  res.json((events || []).filter(e => e.group === req.params.code));
});

app.post('/api/groups/:code/events', auth, requireRole('starosta'), async (req, res) => {
  const { code } = req.params;
  if (req.user.group !== code) return res.status(403).json({ error: 'Это не ваша группа' });
  const { title, date, time, description } = req.body;
  if (!title || !date) return res.status(400).json({ error: 'Нужны title и date' });
  const data = await readJSON('events.json');
  if (!data.events) data.events = [];
  const newEvent = { id: 'e' + Date.now(), group: code, authorId: req.user.id, title, date, time: time || '', description: description || '' };
  data.events.push(newEvent);
  await writeJSON('events.json', data);
  res.json(newEvent);
});

app.delete('/api/events/:id', auth, requireRole('starosta'), async (req, res) => {
  const data = await readJSON('events.json');
  const ev = (data.events || []).find(e => e.id === req.params.id);
  if (!ev) return res.status(404).json({ error: 'Событие не найдено' });
  if (ev.group !== req.user.group) return res.status(403).json({ error: 'Нет доступа' });
  data.events = data.events.filter(e => e.id !== req.params.id);
  await writeJSON('events.json', data);
  res.json({ ok: true });
});

// === ПРЕПОДАВАТЕЛИ ===
app.get('/api/teachers', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  res.json((users || []).filter(u => u.role === 'teacher' || u.role === 'curator').map(u => safeUserFor(req.user, u)));
});

app.get('/api/teachers/:id/office-hours', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  const t = (users || []).find(u => u.id === req.params.id && (u.role === 'teacher' || u.role === 'curator'));
  if (!t) return res.status(404).json({ error: 'Преподаватель не найден' });
  res.json(t.officeHours || []);
});

app.patch('/api/teachers/me/office-hours', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { officeHours } = req.body;
  if (!Array.isArray(officeHours)) return res.status(400).json({ error: 'officeHours должен быть массивом' });
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  users[idx].officeHours = officeHours;
  await writeJSON('users.json', { users });
  res.json({ ok: true, officeHours });
});

app.get('/api/teachers/:id/consultations', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  const t = (users || []).find(u => u.id === req.params.id && (u.role === 'teacher' || u.role === 'curator'));
  if (!t) return res.status(404).json({ error: 'Преподаватель не найден' });
  res.json(t.consultations || []);
});

app.post('/api/teachers/me/consultations', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { title, date, time, place, slots } = req.body;
  if (!title || !date) return res.status(400).json({ error: 'Нужны title и date' });
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  if (!users[idx].consultations) users[idx].consultations = [];
  const consult = {
    id: 'c' + Date.now(), title, date,
    time: time || '', place: place || '',
    slots: (slots || []).map(s => ({ time: s, bookedBy: [] })),
    createdAt: new Date().toISOString()
  };
  users[idx].consultations.push(consult);
  await writeJSON('users.json', { users });
  res.json(consult);
});

app.delete('/api/teachers/me/consultations/:id', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.user.id);
  if (idx < 0) return res.status(404).json({ error: 'Не найден' });
  users[idx].consultations = (users[idx].consultations || []).filter(c => c.id !== req.params.id);
  await writeJSON('users.json', { users });
  res.json({ ok: true });
});

app.post('/api/teachers/:id/consultations/:cid/book', auth, requireRole('starosta', 'student'), async (req, res) => {
  const { slotTime, studentUserId } = req.body;
  if (!slotTime || !studentUserId) return res.status(400).json({ error: 'Нужны slotTime и studentUserId' });
  if (req.user.role === 'student' && studentUserId !== req.user.id) return res.status(403).json({ error: 'Можно записать только себя' });
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Преподаватель не найден' });
  const consult = (users[idx].consultations || []).find(c => c.id === req.params.cid);
  if (!consult) return res.status(404).json({ error: 'Консультация не найдена' });
  const slot = consult.slots.find(s => s.time === slotTime);
  if (!slot) return res.status(404).json({ error: 'Слот не найден' });
  if (!slot.bookedBy.includes(studentUserId)) slot.bookedBy.push(studentUserId);
  await writeJSON('users.json', { users });
  res.json(slot);
});

app.delete('/api/teachers/:id/consultations/:cid/book', auth, requireRole('starosta', 'student'), async (req, res) => {
  const { slotTime, studentUserId } = req.body;
  if (req.user.role === 'student' && studentUserId !== req.user.id) return res.status(403).json({ error: 'Можно снять только себя' });
  const { users } = await readJSON('users.json');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Преподаватель не найден' });
  const consult = (users[idx].consultations || []).find(c => c.id === req.params.cid);
  if (!consult) return res.status(404).json({ error: 'Консультация не найдена' });
  const slot = consult.slots.find(s => s.time === slotTime);
  if (!slot) return res.status(404).json({ error: 'Слот не найден' });
  slot.bookedBy = slot.bookedBy.filter(id => id !== studentUserId);
  await writeJSON('users.json', { users });
  res.json(slot);
});

// === ОБЪЯВЛЕНИЯ ===
app.get('/api/announcements', auth, async (req, res) => {
  const { announcements } = await readJSON('announcements.json');
  let filtered = announcements || [];
  if (req.user.role === 'teacher' || req.user.role === 'curator') {
    filtered = filtered.filter(a => a.authorId === req.user.id);
  } else if (req.user.group) {
    filtered = filtered.filter(a => (a.groups || []).includes(req.user.group));
  }
  filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json(filtered);
});

app.post('/api/announcements', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { groups, title, text, priority } = req.body;
  if (!groups?.length || !title || !text) return res.status(400).json({ error: 'Нужны groups, title, text' });
  const data = await readJSON('announcements.json');
  if (!data.announcements) data.announcements = [];
  const newAnn = {
    id: 'a' + Date.now(), authorId: req.user.id, authorName: req.user.fullName,
    groups, title, text, priority: priority || 'normal',
    createdAt: new Date().toISOString()
  };
  data.announcements.push(newAnn);
  await writeJSON('announcements.json', data);
  res.json(newAnn);
});

app.delete('/api/announcements/:id', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const data = await readJSON('announcements.json');
  const a = (data.announcements || []).find(x => x.id === req.params.id);
  if (!a) return res.status(404).json({ error: 'Не найдено' });
  if (a.authorId !== req.user.id) return res.status(403).json({ error: 'Не ваше' });
  data.announcements = data.announcements.filter(x => x.id !== req.params.id);
  await writeJSON('announcements.json', data);
  res.json({ ok: true });
});

// === МАТЕРИАЛЫ ===
app.get('/api/materials', auth, async (req, res) => {
  const { materials } = await readJSON('materials.json');
  let filtered = materials || [];
  if (req.user.role === 'teacher' || req.user.role === 'curator') {
    filtered = filtered.filter(m => m.authorId === req.user.id);
  } else if (req.user.group) {
    filtered = filtered.filter(m => m.group === req.user.group);
  }
  filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json(filtered);
});

app.post('/api/materials', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { group, subject, title, description, url, type } = req.body;
  if (!group || !title || !url) return res.status(400).json({ error: 'Нужны group, title, url' });
  const data = await readJSON('materials.json');
  if (!data.materials) data.materials = [];
  const newMat = {
    id: 'mat' + Date.now(), authorId: req.user.id, authorName: req.user.fullName,
    group, subject: subject || '', title, description: description || '',
    url, type: type || 'link', createdAt: new Date().toISOString()
  };
  data.materials.push(newMat);
  await writeJSON('materials.json', data);
  res.json(newMat);
});

app.delete('/api/materials/:id', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const data = await readJSON('materials.json');
  const m = (data.materials || []).find(x => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Не найдено' });
  if (m.authorId !== req.user.id) return res.status(403).json({ error: 'Не ваше' });
  data.materials = data.materials.filter(x => x.id !== req.params.id);
  await writeJSON('materials.json', data);
  res.json({ ok: true });
});

// === ПОЛЬЗОВАТЕЛИ ===
app.get('/api/users/:id', auth, async (req, res) => {
  const { users } = await readJSON('users.json');
  const u = (users || []).find(x => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'Пользователь не найден' });
  if (u.id === req.user.id) return res.json(safeUserStaff(u));
  res.json(safeUserFor(req.user, u));
});

app.get('/api/users/:id/stats', auth, async (req, res) => {
  const targetId = req.params.id;
  const { users } = await readJSON('users.json');
  const target = (users || []).find(u => u.id === targetId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (req.user.role === 'student' && targetId !== req.user.id) return res.status(403).json({ error: 'Нет доступа' });
  const lists = await readJSON('working-lists.json');
  const group = target.group;
  if (!group) return res.json({ total: 0, absent: 0, excused: 0, drone: 0, percent: 0 });
  const student = lists[group]?.students?.find(s => s.userId === targetId);
  if (!student) return res.json({ total: 0, absent: 0, excused: 0, drone: 0, percent: 0 });
  const att = student.attendance || {};
  const values = Object.values(att);
  const total = values.length;
  const absent = values.filter(v => v === 'absent').length;
  const excused = values.filter(v => v === 'excused').length;
  const drone = values.filter(v => v === 'drone').length;
  const percent = total ? Math.round(((excused + drone) / total) * 100) : 0;
  res.json({ total, absent, excused, drone, percent });
});

app.get('/api/users/:id/full-stats', auth, async (req, res) => {
  const targetId = req.params.id;
  const { users } = await readJSON('users.json');
  const target = (users || []).find(u => u.id === targetId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (req.user.role === 'student' && targetId !== req.user.id) return res.status(403).json({ error: 'Нет доступа' });

  const lists = await readJSON('working-lists.json');
  const group = target.group;
  const emptyStats = { total: 0, present: 0, absent: 0, excused: 0, drone: 0, percent: 100, absences: [], grades: [], averageGrade: null, fromSchedule: true };
  if (!group) return res.json(emptyStats);

  const schedData = await readJSON('schedule.json');
  const groupSched = schedData?.schedule?.[group];

  function countAllLessonsUpToToday() {
    if (!groupSched) return 0;
    const start = new Date(groupSched.weekStartDate + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let count = 0;
    const d = new Date(start);
    while (d <= today) {
      const dow = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
      if (dow !== 'sun') {
        const lessons = getLessonsForDate(groupSched, d.toISOString().slice(0, 10));
        count += lessons.length;
      }
      d.setDate(d.getDate() + 1);
    }
    return count;
  }

  const dowNames = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const student = lists[group]?.students?.find(s => s.userId === targetId);
  const att = student?.attendance || {};
  const totalAll = countAllLessonsUpToToday();

  let absent = 0, excused = 0, drone = 0;
  const absences = [];
  Object.entries(att).forEach(function(v) {
    const date = v[0], status = v[1];
    const lessons = getLessonsForDate(groupSched, date);
    const lessonsCount = lessons.length || 1;
    if (status === 'absent') absent += lessonsCount;
    else if (status === 'excused') excused += lessonsCount;
    else if (status === 'drone') drone += lessonsCount;
    if (status === 'absent' || status === 'drone') {
      const d = new Date(date + 'T00:00:00');
      absences.push({ date, status, weekday: dowNames[d.getDay()], lessons, lessonsCount });
    }
  });
  absences.sort((a, b) => b.date.localeCompare(a.date));

  const attended = Math.max(0, totalAll - absent - drone);
  const percent = totalAll ? Math.round((attended / totalAll) * 100) : 100;

  const gradesMap = student?.grades || {};
  const grades = Object.entries(gradesMap).map(g => ({ subject: g[0], grade: g[1] }));
  const averageGrade = grades.length ? (grades.reduce((s, g) => s + g.grade, 0) / grades.length).toFixed(2) : null;

  res.json({
    total: totalAll, present: attended, absent, excused, drone, percent,
    absences, grades, averageGrade, fromSchedule: true
  });
});

// === ЗАМЕТКИ ===
app.get('/api/users/:id/notes', auth, requireRole('starosta', 'teacher'), async (req, res) => {
  const { notes } = await readJSON('profile-notes.json');
  res.json((notes || []).filter(n => n.authorId === req.user.id && n.targetUserId === req.params.id));
});

app.post('/api/users/:id/notes', auth, requireRole('starosta', 'teacher'), async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Нужен text' });
  const data = await readJSON('profile-notes.json');
  if (!data.notes) data.notes = [];
  const note = {
    id: 'n' + Date.now(), authorId: req.user.id, targetUserId: req.params.id,
    text, visibility: 'private', createdAt: new Date().toISOString()
  };
  data.notes.push(note);
  await writeJSON('profile-notes.json', data);
  res.json(note);
});

app.delete('/api/notes/:id', auth, requireRole('starosta', 'teacher'), async (req, res) => {
  const data = await readJSON('profile-notes.json');
  const n = (data.notes || []).find(x => x.id === req.params.id);
  if (!n) return res.status(404).json({ error: 'Не найдено' });
  if (n.authorId !== req.user.id) return res.status(403).json({ error: 'Не ваше' });
  data.notes = data.notes.filter(x => x.id !== req.params.id);
  await writeJSON('profile-notes.json', data);
  res.json({ ok: true });
});

// === ЗАЧЁТНАЯ КНИЖКА ===
app.get('/api/users/:id/gradebook', auth, async (req, res) => {
  const targetId = req.params.id;
  if (req.user.role === 'student' && targetId !== req.user.id) return res.status(403).json({ error: 'Нет доступа' });
  const { users } = await readJSON('users.json');
  const target = (users || []).find(u => u.id === targetId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (target.role !== 'student' && target.role !== 'starosta') {
    return res.status(400).json({ error: 'Зачётка есть только у студента или старосты' });
  }
  const data = await readJSON('gradebooks.json');
  const gb = data?.gradebooks?.[targetId];
  if (!gb) {
    return res.json({
      studentId: targetId, fullName: target.fullName, group: target.group,
      empty: true, specialty: null, enrollmentYear: null,
      currentYear: null, currentSemester: null, studyDuration: null, semesters: []
    });
  }
  res.json({ ...gb, fullName: target.fullName, group: target.group, empty: false });
});

app.patch('/api/users/:id/gradebook', auth, async (req, res) => {
  const targetId = req.params.id;
  if (req.user.role !== 'starosta') return res.status(403).json({ error: 'Только староста может менять зачётку' });
  const { specialty, enrollmentYear, currentYear, currentSemester, studyDuration } = req.body;
  const data = await readJSON('gradebooks.json');
  if (!data.gradebooks) data.gradebooks = {};
  if (!data.gradebooks[targetId]) data.gradebooks[targetId] = { studentId: targetId, semesters: [] };
  const gb = data.gradebooks[targetId];
  if (specialty !== undefined) gb.specialty = specialty;
  if (enrollmentYear !== undefined) gb.enrollmentYear = enrollmentYear;
  if (currentYear !== undefined) gb.currentYear = currentYear;
  if (currentSemester !== undefined) gb.currentSemester = currentSemester;
  if (studyDuration !== undefined) gb.studyDuration = studyDuration;
  await writeJSON('gradebooks.json', data);
  res.json(gb);
});

app.post('/api/users/:id/gradebook/records', auth, async (req, res) => {
  const targetId = req.params.id;
  if (req.user.role !== 'starosta') return res.status(403).json({ error: 'Только староста может менять зачётку' });
  const { year, semester, type, record } = req.body;
  if (!year || !semester || !type || !record) return res.status(400).json({ error: 'Нужны year, semester, type, record' });
  if (!['exams', 'credits', 'practice', 'reports'].includes(type)) return res.status(400).json({ error: 'Неверный тип' });
  const data = await readJSON('gradebooks.json');
  if (!data.gradebooks) data.gradebooks = {};
  if (!data.gradebooks[targetId]) data.gradebooks[targetId] = { studentId: targetId, semesters: [] };
  const gb = data.gradebooks[targetId];
  let sem = gb.semesters.find(s => s.year === year && s.semester === semester);
  if (!sem) {
    sem = { year, semester, label: year + ' курс · ' + semester + ' семестр', exams: [], credits: [], practice: [], reports: [] };
    gb.semesters.push(sem);
  }
  if (!sem[type]) sem[type] = [];
  sem[type].push(record);
  await writeJSON('gradebooks.json', data);
  res.json(sem);
});

app.delete('/api/users/:id/gradebook/records/:type/:index', auth, async (req, res) => {
  const targetId = req.params.id;
  if (req.user.role !== 'starosta') return res.status(403).json({ error: 'Только староста может менять зачётку' });
  const { year, semester } = req.query;
  const type = req.params.type;
  const index = parseInt(req.params.index);
  const data = await readJSON('gradebooks.json');
  const gb = data.gradebooks?.[targetId];
  if (!gb) return res.status(404).json({ error: 'Зачётка не найдена' });
  const sem = gb.semesters.find(s => s.year === Number(year) && s.semester === Number(semester));
  if (!sem || !sem[type]) return res.status(404).json({ error: 'Семестр не найден' });
  sem[type].splice(index, 1);
  await writeJSON('gradebooks.json', data);
  res.json(sem);
});

app.get('/api/campus', auth, async (req, res) => {
  const data = await readJSON('campus.json');
  res.json(data?.campus || []);
});

// === РАСПИСАНИЕ ===
app.get('/api/groups/:code/schedule/today', auth, async (req, res) => {
  const code = req.params.code;
  const data = await readJSON('schedule.json');
  const groupSchedule = data?.schedule?.[code];
  if (!groupSchedule) return res.status(404).json({ error: 'Расписание не найдено' });

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dow = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][today.getDay()];
  const dowNames = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const weekNumber = getWeekNumberForDate(groupSchedule, today);
  const dayData = (groupSchedule.weeks[String(weekNumber)] || []).find(d => d.day === dow);
  const lessons = dayData?.lessons || [];

  res.json({
    day: dow, dayName: dowNames[today.getDay()],
    date: today.toISOString().slice(0, 10),
    weekNumber, lessons,
    isWeekend: dow === 'sat' || dow === 'sun'
  });
});

app.get('/api/groups/:code/schedule/weeks', auth, async (req, res) => {
  const code = req.params.code;
  const data = await readJSON('schedule.json');
  const groupSchedule = data?.schedule?.[code];
  if (!groupSchedule) return res.status(404).json({ error: 'Расписание не найдено' });

  const now = new Date();
  const currentWeekStart = new Date(now);
  const dow = currentWeekStart.getDay();
  const diff = (dow === 0 ? -6 : 1) - dow;
  currentWeekStart.setDate(currentWeekStart.getDate() + diff);
  currentWeekStart.setHours(0, 0, 0, 0);

  const weeks = [];
  for (let offset = -8; offset <= 8; offset++) {
    const weekStart = new Date(currentWeekStart);
    weekStart.setDate(weekStart.getDate() + offset * 7);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const weekNumber = getWeekNumberForDate(groupSchedule, weekStart);
    weeks.push({
      offset,
      weekStart: weekStart.toISOString().slice(0, 10),
      weekEnd: weekEnd.toISOString().slice(0, 10),
      weekNumber, isCurrent: offset === 0
    });
  }
  res.json({ weeks });
});

// Расписание преподавателя
app.get('/api/teachers/:id/schedule', auth, async (req, res) => {
  const teacherId = req.params.id;
  const offset = parseInt(req.query.offset) || 0;

  const { users } = await readJSON('users.json');
  const teacher = (users || []).find(u => u.id === teacherId && (u.role === 'teacher' || u.role === 'curator'));
  if (!teacher) return res.status(404).json({ error: 'Преподаватель не найден' });

  const data = await readJSON('schedule.json');
  const allSchedule = data?.schedule || {};

  const now = new Date();
  const currentWeekStart = new Date(now);
  const dow = currentWeekStart.getDay();
  const diff = (dow === 0 ? -6 : 1) - dow;
  currentWeekStart.setDate(currentWeekStart.getDate() + diff);
  currentWeekStart.setHours(0, 0, 0, 0);

  const weekStart = new Date(currentWeekStart);
  weekStart.setDate(weekStart.getDate() + offset * 7);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);

  const daysMap = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };

  Object.keys(allSchedule).forEach(function(groupCode) {
    const gs = allSchedule[groupCode];
    if (!gs || !gs.weeks) return;
    const weekNumber = getWeekNumberForDate(gs, weekStart);
    const dayList = gs.weeks[String(weekNumber)] || [];
    dayList.forEach(function(day) {
      (day.lessons || []).forEach(function(l) {
        if (!isTeacherMatch(teacher.fullName, l.teacher)) return;
        if (!daysMap[day.day]) daysMap[day.day] = [];
        daysMap[day.day].push({
          time: l.time, subject: l.subject, type: l.type,
          room: l.room, group: groupCode
        });
      });
    });
  });

  const days = Object.keys(daysMap).map(function(dayKey) {
    return {
      day: dayKey,
      lessons: daysMap[dayKey].sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    };
  });

  res.json({
    teacherId, teacherName: teacher.fullName, offset,
    weekStartDate: weekStart.toISOString().slice(0, 10),
    weekEndDate: weekEnd.toISOString().slice(0, 10),
    days, availableWeeks: [1, 2]
  });
});

app.get('/api/teachers/:id/schedule/weeks', auth, async (req, res) => {
  const teacherId = req.params.id;
  const { users } = await readJSON('users.json');
  const teacher = (users || []).find(u => u.id === teacherId && (u.role === 'teacher' || u.role === 'curator'));
  if (!teacher) return res.status(404).json({ error: 'Преподаватель не найден' });

  const now = new Date();
  const currentWeekStart = new Date(now);
  const dow = currentWeekStart.getDay();
  const diff = (dow === 0 ? -6 : 1) - dow;
  currentWeekStart.setDate(currentWeekStart.getDate() + diff);
  currentWeekStart.setHours(0, 0, 0, 0);

  const weeks = [];
  for (let offset = -8; offset <= 8; offset++) {
    const weekStart = new Date(currentWeekStart);
    weekStart.setDate(weekStart.getDate() + offset * 7);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weeks.push({
      offset,
      weekStart: weekStart.toISOString().slice(0, 10),
      weekEnd: weekEnd.toISOString().slice(0, 10),
      isCurrent: offset === 0
    });
  }
  res.json({ weeks });
});

app.get('/api/all-groups', auth, async (req, res) => {
  const { groups } = await readJSON('groups.json');
  const facultiesData = await readJSON('faculties.json');
  const faculties = facultiesData?.faculties || [];
  const result = (groups || []).map(function(g) {
    const fac = g.faculty ? faculties.find(f => f.id === g.faculty) : null;
    return {
      code: g.code, name: g.name || '',
      faculty: g.faculty || null,
      facultyName: fac?.shortName || fac?.name || '',
      course: g.course || null
    };
  });
  res.json(result);
});

app.get('/api/search', auth, async (req, res) => {
  const q = (req.query.q || '').toLowerCase().trim();
  if (q.length < 2) return res.json({ groups: [], teachers: [] });

  const { groups } = await readJSON('groups.json');
  const { users } = await readJSON('users.json');
  const facultiesData = await readJSON('faculties.json');
  const faculties = facultiesData?.faculties || [];

  const foundGroups = (groups || [])
    .filter(g => (g.code + ' ' + (g.name || '')).toLowerCase().indexOf(q) !== -1)
    .map(g => {
      const fac = g.faculty ? faculties.find(f => f.id === g.faculty) : null;
      return {
        code: g.code,
        name: g.name || '',
        course: g.course || null,
        facultyId: g.faculty || null,
        facultyName: fac?.shortName || fac?.name || ''
      };
    });

  const foundTeachers = (users || [])
    .filter(u => (u.role === 'teacher' || u.role === 'curator') && u.fullName.toLowerCase().indexOf(q) !== -1)
    .map(u => ({ id: u.id, fullName: u.fullName, faculty: u.faculty, bio: u.bio }));

  res.json({ groups: foundGroups, teachers: foundTeachers });
});
// === ПРЕДМЕТЫ / ОБЩЕЖИТИЯ / ССЫЛКИ ===
app.get('/api/groups/:code/subjects', auth, async (req, res) => {
  const data = await readJSON('subjects.json');
  const subj = data?.subjects?.[req.params.code];
  if (!subj) return res.json({ empty: true, courses: {} });
  res.json(subj);
});

app.get('/api/dormitories', auth, async (req, res) => {
  const data = await readJSON('dormitories.json');
  res.json(data?.dormitories || []);
});

app.get('/api/links', auth, async (req, res) => {
  const data = await readJSON('links.json');
  res.json(data?.links || []);
});

// === РЕЙТИНГ ГРУППЫ ===
app.get('/api/groups/:code/rating', auth, async (req, res) => {
  const code = req.params.code;
  const lists = await readJSON('working-lists.json');
  const list = lists[code];
  if (!list) return res.status(404).json({ error: 'Группа не найдена' });

  const schedData = await readJSON('schedule.json');
  const groupSched = schedData?.schedule?.[code];

  function totalLessons() {
    if (!groupSched) return 0;
    const start = new Date(groupSched.weekStartDate + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let count = 0;
    const d = new Date(start);
    while (d <= today) {
      const dow = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
      if (dow !== 'sun') count += getLessonsForDate(groupSched, d.toISOString().slice(0, 10)).length;
      d.setDate(d.getDate() + 1);
    }
    return count;
  }

  const totalAll = totalLessons();
  const students = (list.students || []).map(s => {
    let absent = 0, drone = 0;
    Object.entries(s.attendance || {}).forEach(v => {
      const lessons = getLessonsForDate(groupSched, v[0]);
      const cnt = lessons.length || 1;
      if (v[1] === 'absent') absent += cnt;
      else if (v[1] === 'drone') drone += cnt;
    });
    const attended = Math.max(0, totalAll - absent - drone);
    const attendPercent = totalAll ? Math.round((attended / totalAll) * 100) : 100;

    const grades = Object.values(s.grades || {});
    const avgGrade = grades.length ? (grades.reduce((a, b) => a + b, 0) / grades.length) : null;
    const gradeScore = avgGrade ? (avgGrade / 5) * 100 : attendPercent;
    const rating = Math.round(attendPercent * 0.6 + gradeScore * 0.4);

    return {
      id: s.id, userId: s.userId, fullName: s.fullName,
      attendPercent, avgGrade: avgGrade ? avgGrade.toFixed(2) : null,
      rating, absent, drone
    };
  });

  students.sort((a, b) => b.rating - a.rating);
  students.forEach((s, i) => s.place = i + 1);
  res.json({ totalLessons: totalAll, students });
});

// === ЖУРНАЛ ПРЕПОДАВАТЕЛЯ ===
app.get('/api/teacher/journal', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { group, subject, type, month } = req.query;
  if (!group || !subject) return res.status(400).json({ error: 'Нужны group и subject' });

  const journalKey = type ? (subject + '|' + type) : subject;
  const data = await readJSON('teacher-journals.json');
  const journal = data.journals?.[group]?.[journalKey];

  const { users } = await readJSON('users.json');
  const students = (users || [])
    .filter(u => (u.role === 'student' || u.role === 'starosta') && u.group === group)
    .map(u => ({ id: u.id, fullName: u.fullName, individualPlan: !!u.individualPlan }));

  const marksMap = journal?.students || {};
  const enriched = students.map(function(s) {
    const studentMarks = marksMap[s.id] || {};
    const nCount = Object.values(studentMarks).filter(m => m === 'Н').length;
    return {
      id: s.id, fullName: s.fullName, individualPlan: !!s.individualPlan,
      nCount, colorLevel: getColorLevel(nCount)
    };
  });

  let targetYear, targetMonth;
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number);
    targetYear = y; targetMonth = m - 1;
  } else {
    const now = new Date();
    targetYear = now.getFullYear();
    targetMonth = now.getMonth();
  }

  const scheduleData = await readJSON('schedule.json');
  const groupSched = scheduleData?.schedule?.[group];

  const dates = [];
  if (groupSched && groupSched.weeks) {
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(targetYear, targetMonth, day);
      const dow = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
      if (dow === 'sun') continue;
      const weekNumber = getWeekNumberForDate(groupSched, d);
      const dayData = (groupSched.weeks[String(weekNumber)] || []).find(x => x.day === dow);
      if (!dayData || !dayData.lessons) continue;
      const hasLesson = dayData.lessons.some(l =>
        l.subject === subject &&
        (!type || l.type === type) &&
        isTeacherMatch(req.user.fullName, l.teacher)
      );
      if (hasLesson) dates.push(d.toISOString().slice(0, 10));
    }
  }

  const markDates = [];
  Object.values(marksMap).forEach(function(studentMarks) {
    Object.keys(studentMarks || {}).forEach(function(d) {
      const dd = new Date(d + 'T00:00:00');
      if (dd.getFullYear() === targetYear && dd.getMonth() === targetMonth) {
        if (!markDates.includes(d)) markDates.push(d);
      }
    });
  });

  const allDates = Array.from(new Set(dates.concat(markDates))).sort();

  const availableMonths = [];
  if (groupSched && groupSched.weeks) {
    const startDate = new Date(groupSched.weekStartDate + 'T00:00:00');
    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + 6);
    const cur = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    while (cur <= endDate) {
      availableMonths.push(cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0'));
      cur.setMonth(cur.getMonth() + 1);
    }
  }

  res.json({
    group, subject, type: type || null,
    month: targetYear + '-' + String(targetMonth + 1).padStart(2, '0'),
    dates: allDates, marks: marksMap, students: enriched,
    availableMonths
  });
});

app.post('/api/teacher/journal/mark', auth, requireRole('teacher', 'curator'), async (req, res) => {
  const { group, subject, type, studentId, date, mark } = req.body;
  if (!group || !subject || !studentId || !date) {
    return res.status(400).json({ error: 'Нужны group, subject, studentId, date' });
  }
  const journalKey = type ? (subject + '|' + type) : subject;
  const data = await readJSON('teacher-journals.json');
  if (!data.journals) data.journals = {};
  if (!data.journals[group]) data.journals[group] = {};
  if (!data.journals[group][journalKey]) {
    data.journals[group][journalKey] = {
      teacherId: req.user.id, subject, type: type || null,
      semester: getCurrentSemester(),
      dates: [], students: {}
    };
  }
  const journal = data.journals[group][journalKey];

  const currentSemester = getCurrentSemester();
  if (journal.semester !== currentSemester) {
    // НЕ стираем старые оценки — архивируем в journal.previousSemesters
    if (!journal.previousSemesters) journal.previousSemesters = [];
    journal.previousSemesters.push({
      semester: journal.semester,
      dates: journal.dates || [],
      students: journal.students || {}
    });
    journal.semester = currentSemester;
    journal.dates = [];
    journal.students = {};
  }

  if (!journal.dates.includes(date)) journal.dates.push(date);
  journal.dates.sort();

  if (!journal.students[studentId]) journal.students[studentId] = {};

  if (mark === null) {
    delete journal.students[studentId][date];
    if (Object.keys(journal.students[studentId]).length === 0) {
      delete journal.students[studentId];
    }
  } else {
    journal.students[studentId][date] = mark;
  }

  await writeJSON('teacher-journals.json', data);
  res.json(journal);
});

// === СРЕДНИЙ БАЛЛ ПО ЗАЧЁТКЕ ===
app.get('/api/users/:id/gradebook-average', auth, async (req, res) => {
  const targetId = req.params.id;
  const { users } = await readJSON('users.json');
  const target = (users || []).find(u => u.id === targetId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (req.user.role === 'student' && targetId !== req.user.id) {
    return res.status(403).json({ error: 'Нет доступа' });
  }
  const data = await readJSON('gradebooks.json');
  const gb = data?.gradebooks?.[targetId];
  if (!gb) return res.json({ average: null, count: 0 });

  const grades = [];
  (gb.semesters || []).forEach(sem => {
    (sem.exams || []).forEach(e => { const g = parseInt(e.grade); if (!isNaN(g) && g >= 2 && g <= 5) grades.push(g); });
    (sem.credits || []).forEach(c => { const g = parseInt(c.grade); if (!isNaN(g) && g >= 2 && g <= 5) grades.push(g); });
  });
  const average = grades.length ? (grades.reduce((a, b) => a + b, 0) / grades.length).toFixed(2) : null;
  res.json({ average, count: grades.length });
});

// === ПОСЕЩАЕМОСТЬ ОТ ПРЕПОДАВАТЕЛЯ ===
app.get('/api/teacher/attendance/:studentId', auth, async (req, res) => {
  const studentId = req.params.studentId;
  const { users } = await readJSON('users.json');
  const student = (users || []).find(u => u.id === studentId);
  if (!student) return res.status(404).json({ error: 'Студент не найден' });

  const data = await readJSON('teacher-journals.json');
  let total = 0, attended = 0, absent = 0, excused = 0;
  const bySubject = {};

  Object.keys(data.journals || {}).forEach(function(groupCode) {
    Object.keys(data.journals[groupCode] || {}).forEach(function(journalKey) {
      const journal = data.journals[groupCode][journalKey];
      const marks = journal.students?.[studentId] || {};
      let subjTotal = 0, subjAttended = 0, subjAbsent = 0, subjExcused = 0;
      Object.values(marks).forEach(function(m) {
        subjTotal++;
        if (m === 'Н') subjAbsent++;
        else if (m === 'С') subjExcused++;
        else subjAttended++;
      });
      total += subjTotal; attended += subjAttended;
      absent += subjAbsent; excused += subjExcused;

      const parts = journalKey.split('|');
      bySubject[journalKey] = {
        subject: parts[0],
        type: parts[1] || null,
        total: subjTotal, attended: subjAttended,
        absent: subjAbsent, excused: subjExcused
      };
    });
  });

  const percent = total ? Math.round(((attended + excused) / total) * 100) : 100;
  res.json({ total, attended, absent, excused, percent, bySubject });
});

// === КУРАТОР ===
app.get('/api/curator/journals', auth, requireRole('curator'), async (req, res) => {
  const data = await readJSON('teacher-journals.json');
  const { users } = await readJSON('users.json');
  const result = [];

  Object.keys(data.journals || {}).forEach(function(groupCode) {
    Object.keys(data.journals[groupCode]).forEach(function(journalKey) {
      const journal = data.journals[groupCode][journalKey];
      const parts = journalKey.split('|');
      const subjectName = parts[0];
      const lessonType = parts[1] || null;
      const teacher = (users || []).find(u => u.id === journal.teacherId);

      let totalMarks = 0, nCount = 0, sCount = 0, gradesCount = 0, gradesSum = 0;
      Object.values(journal.students || {}).forEach(function(marks) {
        Object.values(marks).forEach(function(m) {
          totalMarks++;
          if (m === 'Н') nCount++;
          else if (m === 'С') sCount++;
          else { gradesCount++; gradesSum += parseInt(m); }
        });
      });
      const avgGrade = gradesCount ? (gradesSum / gradesCount).toFixed(2) : null;

      result.push({
        group: groupCode, subject: subjectName, type: lessonType,
        teacherName: teacher?.fullName || 'Неизвестный',
        teacherId: journal.teacherId,
        semester: journal.semester || '—',
        studentsCount: Object.keys(journal.students || {}).length,
        totalMarks, nCount, sCount, avgGrade
      });
    });
  });

  res.json(result);
});

// ✅ ИСПРАВЛЕНО: деструктуризация ПЕРЕД использованием
app.get('/api/curator/journal', auth, requireRole('curator'), async (req, res) => {
  const { group, subject, type } = req.query;
  if (!group || !subject) return res.status(400).json({ error: 'Нужны group и subject' });

  const data = await readJSON('teacher-journals.json');
  const journalKey = type ? (subject + '|' + type) : subject;
  const journal = data.journals?.[group]?.[journalKey];
  if (!journal) return res.status(404).json({ error: 'Журнал не найден' });

  const { users } = await readJSON('users.json');
  const students = (users || [])
    .filter(u => (u.role === 'student' || u.role === 'starosta') && u.group === group)
    .map(function(u) {
      const marks = journal.students?.[u.id] || {};
      const nCount = Object.values(marks).filter(m => m === 'Н').length;
      return {
        id: u.id, fullName: u.fullName, individualPlan: !!u.individualPlan,
        marks, nCount, colorLevel: getColorLevel(nCount)
      };
    });

  res.json({
    group, subject,
    semester: journal.semester || '—',
    dates: journal.dates || [],
    students
  });
});

app.get('/api/curator/student/:id/summary', auth, requireRole('curator'), async (req, res) => {
  const studentId = req.params.id;
  const { users } = await readJSON('users.json');
  const student = (users || []).find(u => u.id === studentId);
  if (!student) return res.status(404).json({ error: 'Студент не найден' });

  const data = await readJSON('teacher-journals.json');
  const result = {
    studentId, fullName: student.fullName, group: student.group,
    individualPlan: !!student.individualPlan, subjects: []
  };

  let totalMarks = 0, attended = 0, absent = 0, excused = 0;
  let gradesSum = 0, gradesCount = 0;

  Object.keys(data.journals || {}).forEach(function(groupCode) {
    Object.keys(data.journals[groupCode]).forEach(function(journalKey) {
      const journal = data.journals[groupCode][journalKey];
      const parts = journalKey.split('|');
      const subjectName = parts[0];
      const lessonType = parts[1] || null;
      const marks = journal.students?.[studentId] || {};
      if (Object.keys(marks).length === 0) return;

      const subj = { subject: subjectName, type: lessonType, group: groupCode, marks, n: 0, s: 0, grades: [] };
      Object.values(marks).forEach(function(m) {
        totalMarks++;
        if (m === 'Н') { subj.n++; absent++; }
        else if (m === 'С') { subj.s++; excused++; }
        else { subj.grades.push(m); attended++; gradesSum += parseInt(m); gradesCount++; }
      });
      result.subjects.push(subj);
    });
  });

  const percent = totalMarks ? Math.round(((attended + excused) / totalMarks) * 100) : 100;
  result.stats = {
    totalMarks, attended, absent, excused, percent,
    avgGrade: gradesCount ? (gradesSum / gradesCount).toFixed(2) : null,
    gradesCount
  };
  res.json(result);
});

// === ПРЕДМЕТЫ ПРЕПОДАВАТЕЛЯ ===
app.get('/api/teacher/my-subjects', auth, requireRole('teacher', 'curator', 'admin'), async (req, res) => {
  const scheduleData = await readJSON('schedule.json');
  const allSchedule = scheduleData?.schedule || {};
  const subjectsMap = {};

  Object.keys(allSchedule).forEach(function(groupCode) {
    const gs = allSchedule[groupCode];
    if (!gs || !gs.weeks) return;
    ['1', '2'].forEach(function(weekKey) {
      const dayList = gs.weeks[weekKey] || [];
      dayList.forEach(function(day) {
        (day.lessons || []).forEach(function(l) {
          if (!isTeacherMatch(req.user.fullName, l.teacher)) return;
          const subject = l.subject || 'Без названия';
          const type = l.type || '—';
          if (!subjectsMap[subject]) subjectsMap[subject] = {};
          if (!subjectsMap[subject][type]) subjectsMap[subject][type] = new Set();
          subjectsMap[subject][type].add(groupCode);
        });
      });
    });
  });

  const result = Object.keys(subjectsMap).sort().map(function(subject) {
    const types = subjectsMap[subject];
    const typeList = Object.keys(types).sort().map(function(type) {
      return { type, groups: Array.from(types[type]).sort() };
    });
    const allGroups = new Set();
    Object.values(types).forEach(set => set.forEach(g => allGroups.add(g)));
    return { subject, types: typeList, groups: Array.from(allGroups).sort() };
  });
  res.json(result);
});

// === АДМИН ===
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Только для администрации' });
  next();
}

async function isGroupAccessible(admin, groupCode) {
  if (admin.scope === 'university') return true;
  if (admin.scope === 'faculty') {
    const { groups } = await readJSON('groups.json');
    const g = (groups || []).find(x => x.code === groupCode);
    return g && g.faculty === admin.facultyId;
  }
  return false;
}

async function getAllowedFaculties(admin) {
  const data = await readJSON('faculties.json');
  const faculties = data?.faculties || [];
  if (admin.scope === 'university') return faculties;
  return faculties.filter(f => f.id === admin.facultyId);
}

app.get('/api/admin/overview', auth, requireAdmin, async (req, res) => {
  const { users } = await readJSON('users.json');
  const { groups } = await readJSON('groups.json');
  const journalsData = await readJSON('teacher-journals.json');
  const { announcements } = await readJSON('announcements.json');

  const allowedFaculties = await getAllowedFaculties(req.user);
  const allowedFacultyIds = allowedFaculties.map(f => f.id);
  const allowedGroups = req.user.scope === 'university'
    ? (groups || [])
    : (groups || []).filter(g => allowedFacultyIds.includes(g.faculty));
  const allowedGroupCodes = allowedGroups.map(g => g.code);

  const students = (users || []).filter(u =>
    (u.role === 'student' || u.role === 'starosta') && allowedGroupCodes.includes(u.group)
  );
  const teachers = (users || []).filter(u => u.role === 'teacher' && (req.user.scope === 'university' || (u.groups || []).some(g => allowedGroupCodes.includes(g))));
  const curators = (users || []).filter(u => u.role === 'curator' && (req.user.scope === 'university' || (u.groups || []).some(g => allowedGroupCodes.includes(g))));
  const starostas = (users || []).filter(u => u.role === 'starosta' && allowedGroupCodes.includes(u.group));

  const journals = journalsData?.journals || {};
  let journalCount = 0;
  Object.keys(journals).forEach(function(gc) {
    if (!allowedGroupCodes.includes(gc)) return;
    journalCount += Object.keys(journals[gc]).length;
  });

  const relevantAnnouncements = (announcements || []).filter(a =>
    req.user.scope === 'university' || (a.groups || []).some(g => allowedGroupCodes.includes(g))
  );

  res.json({
    scope: req.user.scope,
    facultyId: req.user.facultyId || null,
    faculties: allowedFaculties.length,
    groups: allowedGroups.length,
    students: students.length,
    teachers: teachers.length,
    curators: curators.length,
    starostas: starostas.length,
    journals: journalCount,
    announcements: relevantAnnouncements.length
  });
});

app.get('/api/admin/groups', auth, requireAdmin, async (req, res) => {
  const { groups } = await readJSON('groups.json');
  const { users } = await readJSON('users.json');
  const facultiesData = await readJSON('faculties.json');
  const faculties = facultiesData?.faculties || [];

  const allowedFaculties = await getAllowedFaculties(req.user);
  const allowedFacultyIds = allowedFaculties.map(f => f.id);
  const filtered = req.user.scope === 'university'
    ? (groups || [])
    : (groups || []).filter(g => allowedFacultyIds.includes(g.faculty));

  const enriched = filtered.map(function(g) {
    const fac = g.faculty ? faculties.find(f => f.id === g.faculty) : null;
    const students = (users || []).filter(u => (u.role === 'student' || u.role === 'starosta') && u.group === g.code);
    const starosta = (users || []).find(u => u.role === 'starosta' && u.group === g.code);
    const curator = g.curatorId ? (users || []).find(u => u.id === g.curatorId) : null;
    return {
      code: g.code, name: g.name || '', course: g.course || null,
      facultyId: g.faculty || null,
      facultyName: fac?.shortName || fac?.name || '',
      studentsCount: students.length,
      starostaName: starosta?.fullName || null,
      curatorName: curator?.fullName || null
    };
  });
  res.json(enriched);
});

app.get('/api/admin/students', auth, requireAdmin, async (req, res) => {
  const { groups } = await readJSON('groups.json');
  const { users } = await readJSON('users.json');
  const allowedFaculties = await getAllowedFaculties(req.user);
  const allowedFacultyIds = allowedFaculties.map(f => f.id);
  const allowedGroups = req.user.scope === 'university'
    ? (groups || [])
    : (groups || []).filter(g => allowedFacultyIds.includes(g.faculty));
  const allowedGroupCodes = allowedGroups.map(g => g.code);

  const students = (users || [])
    .filter(u => (u.role === 'student' || u.role === 'starosta') && allowedGroupCodes.includes(u.group))
    .map(u => ({
      id: u.id, fullName: u.fullName, group: u.group, email: u.email,
      individualPlan: !!u.individualPlan, role: u.role, birthday: u.birthday
    }))
    .sort((a, b) => (a.group + a.fullName).localeCompare(b.group + b.fullName));
  res.json(students);
});

app.get('/api/admin/teachers', auth, requireAdmin, async (req, res) => {
  const { users } = await readJSON('users.json');
  const { groups } = await readJSON('groups.json');
  const facultiesData = await readJSON('faculties.json');
  const faculties = facultiesData?.faculties || [];
  const allowedFaculties = await getAllowedFaculties(req.user);
  const allowedFacultyIds = allowedFaculties.map(f => f.id);
  const allowedGroups = req.user.scope === 'university'
    ? (groups || [])
    : (groups || []).filter(g => allowedFacultyIds.includes(g.faculty));
  const allowedGroupCodes = allowedGroups.map(g => g.code);

  const teachers = (users || [])
    .filter(u => u.role === 'teacher' || u.role === 'curator')
    .filter(u => req.user.scope === 'university' || (u.groups || []).some(g => allowedGroupCodes.includes(g)))
    .map(u => {
      const fac = u.faculty ? faculties.find(f => f.id === u.faculty) : null;
      return {
        id: u.id, fullName: u.fullName, role: u.role, email: u.email,
        bio: u.bio || '', facultyId: u.faculty || null,
        facultyName: fac?.shortName || fac?.name || '',
        groups: u.groups || []
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  res.json(teachers);
});

app.get('/api/admin/journals', auth, requireAdmin, async (req, res) => {
  const journalsData = await readJSON('teacher-journals.json');
  const { users } = await readJSON('users.json');
  const allowedFaculties = await getAllowedFaculties(req.user);
  const allowedFacultyIds = allowedFaculties.map(f => f.id);
  const { groups } = await readJSON('groups.json');
  const allowedGroups = req.user.scope === 'university'
    ? (groups || [])
    : (groups || []).filter(g => allowedFacultyIds.includes(g.faculty));
  const allowedGroupCodes = allowedGroups.map(g => g.code);

  const journals = journalsData?.journals || {};
  const result = [];

  Object.keys(journals).forEach(function(groupCode) {
    if (!allowedGroupCodes.includes(groupCode)) return;
    Object.keys(journals[groupCode]).forEach(function(journalKey) {
      const journal = journals[groupCode][journalKey];
      const teacher = (users || []).find(u => u.id === journal.teacherId);
      const parts = journalKey.split('|');
      const subjectName = parts[0];
      const lessonType = parts[1] || null;

      let totalMarks = 0, nCount = 0, sCount = 0, gradesCount = 0, gradesSum = 0;
      Object.values(journal.students || {}).forEach(function(marks) {
        Object.values(marks).forEach(function(m) {
          totalMarks++;
          if (m === 'Н') nCount++;
          else if (m === 'С') sCount++;
          else { gradesCount++; gradesSum += parseInt(m); }
        });
      });

      result.push({
        group: groupCode, subject: subjectName, type: lessonType,
        teacherId: journal.teacherId,
        teacherName: teacher?.fullName || 'Неизвестный',
        semester: journal.semester || '—',
        studentsCount: Object.keys(journal.students || {}).length,
        totalMarks, nCount, sCount,
        avgGrade: gradesCount ? (gradesSum / gradesCount).toFixed(2) : null
      });
    });
  });

  result.sort((a, b) => (a.group + a.subject).localeCompare(b.group + b.subject));
  res.json(result);
});

app.get('/api/admin/journal', auth, requireAdmin, async (req, res) => {
  const { group, subject, type } = req.query;
  if (!group || !subject) return res.status(400).json({ error: 'Нужны group и subject' });

  if (!(await isGroupAccessible(req.user, group))) {
    return res.status(403).json({ error: 'Нет доступа к этой группе' });
  }

  const data = await readJSON('teacher-journals.json');
  const journalKey = type ? (subject + '|' + type) : subject;
  const journal = data.journals?.[group]?.[journalKey];
  if (!journal) return res.status(404).json({ error: 'Журнал не найден' });

  const { users } = await readJSON('users.json');
  const teacher = (users || []).find(u => u.id === journal.teacherId);

  const students = (users || [])
    .filter(u => (u.role === 'student' || u.role === 'starosta') && u.group === group)
    .map(function(u) {
      const marks = journal.students?.[u.id] || {};
      const nCount = Object.values(marks).filter(m => m === 'Н').length;
      return {
        id: u.id, fullName: u.fullName, individualPlan: !!u.individualPlan,
        marks, nCount, colorLevel: getColorLevel(nCount)
      };
    });

  res.json({
    group, subject,
    teacherName: teacher?.fullName || 'Неизвестный',
    semester: journal.semester || '—',
    dates: journal.dates || [],
    students
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ Сервер запущен: http://localhost:${PORT}`);
});
