import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, ScrollView, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { Card, Button, Input, StatusPill, Loading, Avatar, Chips, confirm } from '../components/ui';
import { useApi } from '../hooks';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { can } from '../permissions';
import { colors, statusMeta } from '../theme';

const FILTERS = [['ALL', 'Todas'], ['PENDING', 'Pendientes'], ['IN_PROGRESS', 'En curso'], ['DONE', 'Hechas']];
const NEXT = { PENDING: 'IN_PROGRESS', IN_PROGRESS: 'DONE', DONE: 'PENDING' };

export function TasksScreen({ route, navigation }) {
  const { user } = useAuth();
  const { projectId } = route.params;
  const { data, setData, loading, reload } = useApi(() => api.getTasks(projectId), [projectId]);
  const [filter, setFilter] = useState('ALL');
  if (loading) return <Loading />;
  const list = (data || []).filter((t) => filter === 'ALL' || t.status === filter);

  // Avance rápido: tocar la píldora de estado pasa PENDING → IN_PROGRESS → DONE.
  const advance = async (t) => {
    const status = NEXT[t.status];
    setData((d) => d.map((x) => (x.id === t.id ? { ...x, status } : x)));
    try { await api.setTaskStatus(t.id, status); }
    catch (e) { Alert.alert('Error', e.message); reload(); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Chips options={FILTERS} value={filter} onChange={setFilter} style={{ padding: 12, paddingBottom: 0 }} />
      {can(user, 'manageTasks') && <Button title="+ Nueva tarea" onPress={() => navigation.navigate('TaskForm', { projectId })} style={{ marginHorizontal: 16, marginTop: 4 }} />}
      <Text style={s.tip}>Toca el estado para avanzarlo: PENDING → IN_PROGRESS → DONE.</Text>
      <FlatList
        data={list} keyExtractor={(i) => String(i.id)} contentContainerStyle={{ padding: 16, paddingTop: 4 }}
        refreshing={false} onRefresh={reload}
        ListEmptyComponent={<Text style={{ textAlign: 'center', color: colors.muted, marginTop: 30 }}>Sin tareas</Text>}
        renderItem={({ item }) => (
          <Card onPress={() => navigation.navigate('TaskDetail', { id: item.id })}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1, paddingRight: 8 }}>{item.title}</Text>
              <TouchableOpacity onPress={() => advance(item)}><StatusPill status={item.status} /></TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
              <Avatar name={item.assignee.name} size={22} />
              <Text style={s.meta}>  {item.assignee.name} · Vence {item.due || '—'} · {item.code}</Text>
            </View>
          </Card>
        )}
      />
    </View>
  );
}

export function TaskDetailScreen({ route, navigation }) {
  const { user } = useAuth();
  const { data: t, setData, loading } = useApi(() => api.getTask(route.params.id), [route.params.id]);
  const [saving, setSaving] = useState(false);
  if (loading || !t) return <Loading />;

  const change = async (status) => {
    if (status === t.status) return;
    setSaving(true);
    try { await api.setTaskStatus(t.id, status); setData({ ...t, status }); }
    catch (e) { Alert.alert('Error', e.message); }
    finally { setSaving(false); }
  };

  const remove = () =>
    confirm('Eliminar tarea', `Se eliminará «${t.title}». Esta acción no se puede deshacer.`, async () => {
      try { await api.deleteTask(t.id); navigation.goBack(); }
      catch (e) { Alert.alert('Error', e.message); }
    });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ backgroundColor: colors.navy, padding: 20 }}>
        <Text style={{ color: '#9fb4cf', fontSize: 11 }}>{t.project.name} · {t.code}</Text>
        <Text style={{ color: '#fff', fontSize: 21, fontWeight: '800', marginVertical: 8 }}>{t.title}</Text>
        <StatusPill status={t.status} />
      </View>
      <View style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          {[['RESPONSABLE', t.assignee.name], ['VENCE', t.due || '—'], ['PRIORIDAD', t.priority], ['ESTIMADO', `${t.hours} h`]].map(([k, v]) => (
            <View key={k} style={{ flex: 1 }}><Text style={s.k}>{k}</Text><Text style={s.v}>{v}</Text></View>
          ))}
        </View>
        <Text style={{ color: colors.text, lineHeight: 20, marginBottom: 20 }}>{t.description}</Text>
        <Text style={s.k}>CAMBIAR ESTADO</Text>
        <View style={{ flexDirection: 'row' }}>
          {Object.keys(statusMeta).map((st) => (
            <TouchableOpacity key={st} disabled={saving} onPress={() => change(st)} style={[s.st, t.status === st && s.stOn]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: t.status === st ? '#fff' : colors.text }}>{st}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {can(user, 'manageTasks') && (
          <View style={{ flexDirection: 'row', marginTop: 20 }}>
            <Button title="Editar" variant="secondary" style={{ flex: 1, marginRight: 8 }} onPress={() => navigation.navigate('TaskForm', { id: t.id })} />
            <Button title="Eliminar" style={{ flex: 1, backgroundColor: colors.danger }} onPress={remove} />
          </View>
        )}
      </View>
    </ScrollView>
  );
}

// Crea una tarea en route.params.projectId o, si llega route.params.id, edita la existente.
export function TaskFormScreen({ route, navigation }) {
  const { id, projectId } = route.params;
  const [f, setF] = useState({ title: '', description: '', due: '', priority: 'Media', hours: '', assigneeId: null });
  const [team, setTeam] = useState([]);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    (async () => {
      try {
        const t = id ? await api.getTask(id) : null;
        const p = await api.getProject(t ? t.projectId : projectId);
        setTeam(p.team);
        if (t) setF({ title: t.title, description: t.description, due: t.due, priority: t.priority, hours: String(t.hours), assigneeId: t.assigneeId });
      } catch (e) { Alert.alert('Error', e.message); }
      finally { setReady(true); }
    })();
  }, [id, projectId]);

  const save = async () => {
    if (f.title.trim().length < 3) return Alert.alert('Falta el título', 'Ingresa el título de la tarea.');
    if (!f.assigneeId) return Alert.alert('Falta el responsable', 'Elige a un integrante del equipo.');
    if (f.due && !/^\d{4}-\d{2}-\d{2}$/.test(f.due)) return Alert.alert('Fecha no válida', 'Usa el formato AAAA-MM-DD.');
    if (f.hours && !/^\d+(\.\d+)?$/.test(f.hours)) return Alert.alert('Horas no válidas', 'Ingresa un número de horas.');
    setLoading(true);
    try { await (id ? api.updateTask(id, f) : api.createTask(projectId, f)); navigation.goBack(); }
    catch (e) { Alert.alert('Error', e.message); }
    finally { setLoading(false); }
  };

  if (!ready) return <Loading />;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Input label="Título" value={f.title} onChangeText={set('title')} autoCapitalize="sentences" />
      <Input label="Descripción" value={f.description} onChangeText={set('description')} multiline style={{ minHeight: 90, textAlignVertical: 'top' }} autoCapitalize="sentences" />
      <Input label="Fecha de vencimiento (AAAA-MM-DD)" value={f.due} onChangeText={set('due')} />
      <Input label="Horas estimadas" value={f.hours} onChangeText={set('hours')} keyboardType="decimal-pad" />
      <Text style={s.label}>Prioridad</Text>
      <Chips options={['Alta', 'Media', 'Baja'].map((x) => [x, x])} value={f.priority} onChange={set('priority')} style={{ marginBottom: 14 }} />
      <Text style={s.label}>Responsable</Text>
      <Chips options={team.map((u) => [u.id, u.name])} value={f.assigneeId} onChange={set('assigneeId')} style={{ marginBottom: 14 }} />
      <Button title={id ? 'Guardar cambios' : 'Crear tarea'} onPress={save} loading={loading} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  tip: { fontSize: 11, color: colors.blue, paddingHorizontal: 16, paddingVertical: 8 },
  meta: { color: colors.muted, fontSize: 11 },
  k: { fontSize: 10, color: colors.muted, fontWeight: '700', letterSpacing: 1, marginBottom: 4 },
  v: { color: colors.text, fontWeight: '600', fontSize: 12 },
  st: { flex: 1, padding: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', alignItems: 'center', marginRight: 6, marginTop: 6, borderRadius: 6 },
  stOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  label: { fontSize: 12, color: colors.muted, marginBottom: 6, fontWeight: '600' },
});
