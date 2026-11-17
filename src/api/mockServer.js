import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { users, projects, tasks, messages, notifications } from './mockData';
import { emitMock } from './socket';
import { can, roleName } from '../permissions';

const delay = (ms = 350) => new Promise((r) => setTimeout(r, ms));
const fail = (status, message) => Object.assign(new Error(message), { status });
const publicUser = ({ password, ...u }) => u;
const tokens = new Map(); // token -> userId
let nextId = { project: 100, task: 100, message: 100 };

// shortcut: SHA-256 sin sal basta para la demo local; el backend real debe usar bcrypt/argon2.
const hash = (p) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, p);

// ---- Persistencia: toda la "base de datos" se guarda como JSON en AsyncStorage ----
const DB_KEY = 'webstrategy.db.v1';
const tables = { users, projects, tasks, messages, notifications };

let ready;
const load = () =>
  (ready ??= (async () => {
    try {
      const saved = JSON.parse(await AsyncStorage.getItem(DB_KEY));
      if (!saved) return;
      for (const k in tables) tables[k].splice(0, tables[k].length, ...saved[k]);
      saved.tokens.forEach(([t, id]) => tokens.set(t, id));
      nextId = saved.nextId;
    } catch {} // base dañada o ausente: se continúa con los datos semilla
  })());

const save = () =>
  AsyncStorage.setItem(DB_KEY, JSON.stringify({ ...tables, tokens: [...tokens], nextId })).catch(() => {});

// ---- Ayudantes ----
function auth(token) {
  const user = users.find((u) => u.id === tokens.get(token));
  if (!user || user.active === false) throw fail(401, 'Sesión expirada');
  return user;
}

const need = (user, action) => {
  if (!can(user, action)) throw fail(403, 'No tienes permisos para esta acción');
};

const memberProjects = (user) =>
  can(user, 'seeAllProjects') ? projects : projects.filter((p) => p.members.includes(user.id));

function projectFor(user, id) {
  const p = memberProjects(user).find((x) => x.id === id);
  if (!p) throw fail(404, 'Proyecto no encontrado');
  return p;
}

function taskFor(user, id) {
  const t = tasks.find((x) => x.id === id);
  if (!t) throw fail(404, 'Tarea no encontrada');
  projectFor(user, t.projectId);
  return t;
}

const byId = (id) => users.find((u) => u.id === id);
const fullTask = (t) => ({ ...t, assignee: publicUser(byId(t.assigneeId)), project: projects.find((p) => p.id === t.projectId) });

function withDetails(p) {
  const pt = tasks.filter((t) => t.projectId === p.id);
  return { ...p, openTasks: pt.filter((t) => t.status !== 'DONE').length, team: p.members.map((id) => publicUser(byId(id))) };
}

// El avance y el estado del proyecto se derivan de sus tareas.
function recalc(projectId) {
  const p = projects.find((x) => x.id === projectId);
  const pt = tasks.filter((x) => x.projectId === projectId);
  p.progress = pt.length ? Math.round((pt.filter((x) => x.status === 'DONE').length / pt.length) * 100) : 0;
  p.status = p.progress === 100 ? 'DONE' : pt.some((x) => x.status !== 'PENDING') ? 'IN_PROGRESS' : 'PENDING';
}

const todayLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ['PENDING', 'IN_PROGRESS', 'DONE'];

function projectFields(body, current) {
  const name = (body.name ?? current?.name ?? '').trim();
  if (name.length < 3) throw fail(400, 'El nombre del proyecto es obligatorio');
  const end = body.end ?? current?.end ?? '';
  if (end && !DATE.test(end)) throw fail(400, 'Fecha no válida (AAAA-MM-DD)');
  const members = (body.members ?? current?.members ?? []).filter((id) => byId(id));
  return { name, end, members, client: (body.client ?? current?.client ?? '').trim() || 'Interno', description: body.description ?? current?.description ?? '' };
}

function taskFields(body, project, current) {
  const title = (body.title ?? current?.title ?? '').trim();
  if (title.length < 3) throw fail(400, 'El título de la tarea es obligatorio');
  const due = body.due ?? current?.due ?? '';
  if (due && !DATE.test(due)) throw fail(400, 'Fecha no válida (AAAA-MM-DD)');
  const assigneeId = body.assigneeId ?? current?.assigneeId;
  if (!project.members.includes(assigneeId)) throw fail(400, 'El responsable debe pertenecer al equipo del proyecto');
  const priority = body.priority ?? current?.priority ?? 'Media';
  if (!['Alta', 'Media', 'Baja'].includes(priority)) throw fail(400, 'Prioridad no válida');
  return { title, due, assigneeId, priority, hours: Math.max(0, Number(body.hours ?? current?.hours) || 0), description: body.description ?? current?.description ?? '' };
}

// Enrutador: método + ruta -> respuesta JSON, igual que la API REST real.
export async function mockRequest(method, path, body, token) {
  await Promise.all([load(), delay()]);
  const res = await route(method, path, body || {}, token);
  if (method !== 'GET') await save();
  return res;
}

async function route(method, path, body, token) {
  let m;

  if (method === 'POST' && path === '/auth/login') {
    const u = users.find((x) => x.email.toLowerCase() === body.email.trim().toLowerCase());
    if (!u || u.password !== (await hash(body.password))) throw fail(401, 'Correo o contraseña incorrectos');
    if (u.active === false) throw fail(403, 'Tu cuenta está desactivada. Contacta al administrador.');
    const t = `jwt.${u.id}.${Date.now()}`;
    tokens.set(t, u.id);
    return { token: t, user: publicUser(u) };
  }
  if (method === 'POST' && path === '/auth/register') {
    if (users.some((x) => x.email.toLowerCase() === body.email.toLowerCase()))
      throw fail(409, 'Ese correo ya está registrado');
    // El rol Administrador no se puede autoasignar: solo otro administrador lo otorga.
    const role = body.role === 'LEADER' ? 'LEADER' : 'MEMBER';
    const u = { id: users.length + 1, name: body.name, email: body.email, password: await hash(body.password), role, phone: '', photo: null, notifications: true, active: true };
    users.push(u);
    const t = `jwt.${u.id}.${Date.now()}`;
    tokens.set(t, u.id);
    return { token: t, user: publicUser(u) };
  }
  if (method === 'POST' && path === '/auth/forgot-password') {
    // El backend real enviaría un correo con un enlace de restauración.
    return { ok: true };
  }
  if (method === 'GET' && path === '/auth/validate') {
    return { user: publicUser(auth(token)) };
  }

  const user = auth(token);

  if (method === 'POST' && path === '/auth/change-password') {
    if (user.password !== (await hash(body.currentPassword))) throw fail(400, 'La contraseña actual no coincide');
    user.password = await hash(body.newPassword);
    return { ok: true };
  }
  if (method === 'GET' && path === '/me') return publicUser(user);
  if (method === 'PUT' && path === '/me') {
    Object.assign(user, { name: body.name ?? user.name, phone: body.phone ?? user.phone, photo: body.photo ?? user.photo, notifications: body.notifications ?? user.notifications });
    return publicUser(user);
  }

  // ---- Gestión de usuarios ----
  if (method === 'GET' && path === '/users') {
    need(user, 'listUsers');
    return users.map(publicUser);
  }
  if ((m = path.match(/^\/users\/(\d+)$/)) && method === 'PATCH') {
    need(user, 'manageUsers');
    const u = byId(+m[1]);
    if (!u) throw fail(404, 'Usuario no encontrado');
    if (u.id === user.id) throw fail(400, 'No puedes modificar tu propia cuenta desde aquí');
    if (body.role !== undefined) {
      if (!roleName[body.role]) throw fail(400, 'Rol no válido');
      u.role = body.role;
    }
    if (body.active !== undefined) u.active = !!body.active; // false = desactivado, true = restaurado
    return publicUser(u);
  }

  if (method === 'GET' && path === '/dashboard/metrics') {
    const mine = memberProjects(user).map((p) => p.id);
    const my = tasks.filter((t) => mine.includes(t.projectId));
    return {
      projects: mine.length,
      pending: my.filter((t) => t.status !== 'DONE').length,
      inProgress: my.filter((t) => t.status === 'IN_PROGRESS').length,
      done: my.filter((t) => t.status === 'DONE').length,
      pendingOnly: my.filter((t) => t.status === 'PENDING').length,
    };
  }

  // ---- Proyectos ----
  if (method === 'GET' && path === '/projects') return memberProjects(user).map(withDetails);
  if (method === 'POST' && path === '/projects') {
    need(user, 'manageProjects');
    const f = projectFields(body);
    const p = { id: ++nextId.project, code: `WS-${nextId.project}`, status: 'PENDING', progress: 0, start: todayLocal(), leaderId: user.id, ...f, members: [...new Set([user.id, ...f.members])] };
    projects.unshift(p);
    return withDetails(p);
  }
  if ((m = path.match(/^\/projects\/(\d+)$/))) {
    const p = projectFor(user, +m[1]);
    if (method === 'GET') return withDetails(p);
    need(user, 'manageProjects');
    if (method === 'PUT') {
      const f = projectFields(body, p);
      Object.assign(p, f, { members: [...new Set([p.leaderId, ...f.members])] });
      return withDetails(p);
    }
    if (method === 'DELETE') {
      // Borra en cascada las tareas y mensajes del proyecto.
      projects.splice(projects.indexOf(p), 1);
      for (const table of [tasks, messages]) table.splice(0, table.length, ...table.filter((x) => x.projectId !== p.id));
      return { ok: true };
    }
  }

  // ---- Tareas ----
  if (method === 'GET' && path === '/tasks') {
    const mine = memberProjects(user).map((p) => p.id);
    return tasks.filter((t) => mine.includes(t.projectId)).map(fullTask);
  }
  if ((m = path.match(/^\/projects\/(\d+)\/tasks$/))) {
    const p = projectFor(user, +m[1]);
    if (method === 'GET') return tasks.filter((t) => t.projectId === p.id).map(fullTask);
    if (method === 'POST') {
      need(user, 'manageTasks');
      // Correlativo por proyecto: siguiente al mayor sufijo existente (WS-114-10 -> WS-114-11).
      const n = Math.max(0, ...tasks.filter((x) => x.projectId === p.id).map((x) => +x.code.split('-').pop() || 0)) + 1;
      const t = { id: ++nextId.task, code: `${p.code}-${String(n).padStart(2, '0')}`, projectId: p.id, status: 'PENDING', ...taskFields(body, p) };
      tasks.push(t);
      recalc(p.id);
      return fullTask(t);
    }
  }
  if ((m = path.match(/^\/tasks\/(\d+)$/))) {
    const t = taskFor(user, +m[1]);
    if (method === 'GET') return fullTask(t);
    need(user, 'manageTasks');
    if (method === 'PUT') {
      Object.assign(t, taskFields(body, projects.find((p) => p.id === t.projectId), t));
      return fullTask(t);
    }
    if (method === 'DELETE') {
      tasks.splice(tasks.indexOf(t), 1);
      recalc(t.projectId);
      return { ok: true };
    }
  }
  if ((m = path.match(/^\/tasks\/(\d+)\/status$/)) && method === 'PATCH') {
    const t = taskFor(user, +m[1]);
    if (!STATUSES.includes(body.status)) throw fail(400, 'Estado no válido');
    t.status = body.status;
    recalc(t.projectId);
    return t;
  }

  // ---- Chat ----
  if ((m = path.match(/^\/projects\/(\d+)\/messages$/))) {
    const projectId = projectFor(user, +m[1]).id;
    if (method === 'GET') {
      return messages.filter((x) => x.projectId === projectId).map((x) => ({ ...x, user: publicUser(byId(x.userId)) }));
    }
    if (method === 'POST') {
      const msg = { id: ++nextId.message, projectId, userId: user.id, text: body.text, at: new Date().toISOString() };
      messages.push(msg);
      const full = { ...msg, user: publicUser(user) };
      // Simula la respuesta de un compañero llegando por el socket.
      setTimeout(() => {
        const other = users.find((u) => u.id !== user.id && projects.find((p) => p.id === projectId)?.members.includes(u.id));
        if (!other) return;
        const reply = { id: ++nextId.message, projectId, userId: other.id, text: 'Recibido, lo reviso ahora.', at: new Date().toISOString() };
        messages.push(reply);
        save();
        emitMock(projectId, { ...reply, user: publicUser(other) });
      }, 2200);
      return full;
    }
  }
  if (method === 'GET' && path === '/notifications') return notifications;

  throw fail(404, `Ruta no encontrada: ${method} ${path}`);
}
