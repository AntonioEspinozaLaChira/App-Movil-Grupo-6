// Única fuente de permisos por rol: la usan la interfaz (qué se muestra) y el servidor (qué se permite).
export const roleName = { ADMIN: 'Administrador', LEADER: 'Jefe de proyecto', MEMBER: 'Colaborador' };

const PERMS = {
  manageUsers: ['ADMIN'],
  listUsers: ['ADMIN', 'LEADER'], // el jefe necesita la lista para armar equipos
  manageProjects: ['ADMIN', 'LEADER'],
  manageTasks: ['ADMIN', 'LEADER'],
  seeAllProjects: ['ADMIN', 'LEADER'],
};

export const can = (user, action) => !!user && PERMS[action].includes(user.role);
