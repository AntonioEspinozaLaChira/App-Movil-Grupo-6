import React, { useState } from 'react';
import { View, Text, FlatList, TextInput, Alert, StyleSheet } from 'react-native';
import { Card, Button, Loading, Avatar, Chips, confirm } from '../components/ui';
import { useApi } from '../hooks';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { roleName } from '../permissions';
import { colors } from '../theme';

const FILTERS = [['ALL', 'Todos'], ['ON', 'Activos'], ['OFF', 'Desactivados']];
const ROLES = Object.entries(roleName);

// Gestión de usuarios (solo Administrador): roles, desactivación y restauración.
export default function UsersScreen() {
  const { user: me } = useAuth();
  const { data, setData, loading, reload } = useApi(() => api.getUsers());
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('ALL');
  if (loading) return <Loading />;

  const list = (data || []).filter((u) =>
    `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()) &&
    (filter === 'ALL' || (filter === 'ON') === (u.active !== false)));

  const update = async (u, patch) => {
    try {
      const saved = await api.updateUser(u.id, patch);
      setData((d) => d.map((x) => (x.id === u.id ? saved : x)));
    } catch (e) { Alert.alert('Error', e.message); }
  };

  const deactivate = (u) =>
    confirm('Desactivar usuario', `${u.name} no podrá iniciar sesión hasta que lo restaures.`, () => update(u, { active: false }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 16, paddingBottom: 0 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Buscar por nombre o correo" placeholderTextColor={colors.muted} style={s.search} />
        <Chips options={FILTERS} value={filter} onChange={setFilter} style={{ marginTop: 10 }} />
      </View>
      <FlatList
        data={list} keyExtractor={(i) => String(i.id)} contentContainerStyle={{ padding: 16, paddingTop: 6 }}
        refreshing={false} onRefresh={reload}
        ListEmptyComponent={<Text style={{ textAlign: 'center', color: colors.muted, marginTop: 30 }}>Sin usuarios</Text>}
        renderItem={({ item: u }) => {
          const active = u.active !== false;
          return (
            <Card style={!active && { opacity: 0.75 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                <Avatar name={u.name} photo={u.photo} size={38} />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{u.name}{u.id === me.id ? ' (tú)' : ''}</Text>
                  <Text style={s.meta}>{u.email}</Text>
                </View>
                <Text style={[s.state, { color: active ? colors.success : colors.danger }]}>{active ? 'ACTIVO' : 'DESACTIVADO'}</Text>
              </View>
              {u.id === me.id ? (
                <Text style={s.meta}>{roleName[u.role]} · tu propia cuenta se gestiona desde Perfil.</Text>
              ) : (
                <>
                  <Text style={s.k}>ROL</Text>
                  <Chips options={ROLES} value={u.role} onChange={(role) => role !== u.role && update(u, { role })} />
                  {active
                    ? <Button title="Desactivar" variant="secondary" style={s.btn} onPress={() => deactivate(u)} />
                    : <Button title="Restaurar usuario" style={s.btn} onPress={() => update(u, { active: true })} />}
                </>
              )}
            </Card>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  search: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 6, padding: 11 },
  meta: { color: colors.muted, fontSize: 11 },
  k: { fontSize: 10, color: colors.muted, fontWeight: '700', letterSpacing: 1, marginBottom: 6 },
  state: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  btn: { marginTop: 6, paddingVertical: 10 },
});
