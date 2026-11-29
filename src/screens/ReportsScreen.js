import React, { useState } from 'react';
import { View, Text, ScrollView, TextInput, RefreshControl, Alert, StyleSheet } from 'react-native';
import { Card, Button, StatusPill, ProgressBar, Loading, Chips } from '../components/ui';
import { useApi, todayLocal } from '../hooks';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { exportReportPdf } from '../reportPdf';
import { colors, statusMeta } from '../theme';

const STATUS = [['ALL', 'Todos'], ...Object.entries(statusMeta).map(([k, m]) => [k, m.label])];
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

// Cuenta por clave: [[clave, total, hechas], ...] ordenado de mayor a menor.
function groupBy(list, key) {
  const g = {};
  for (const t of list) {
    const k = key(t);
    g[k] ??= [k, 0, 0];
    g[k][1]++;
    if (t.status === 'DONE') g[k][2]++;
  }
  return Object.values(g).sort((a, b) => b[1] - a[1]);
}

const Bar = ({ label, n, total, right }) => (
  <View style={{ marginBottom: 10 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
      <Text style={{ color: colors.text, fontSize: 12, flex: 1 }}>{label}</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>{right ?? `${n} · ${pct(n, total)}%`}</Text>
    </View>
    <ProgressBar value={pct(n, total)} />
  </View>
);

export default function ReportsScreen({ navigation }) {
  const { user } = useAuth();
  const { data, loading, reload } = useApi(() => api.getAllTasks());
  const [q, setQ] = useState('');
  const [project, setProject] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [exporting, setExporting] = useState(false);
  if (loading) return <Loading />;

  const all = data || [];
  const projects = [['ALL', 'Todos'], ...groupBy(all, (t) => t.projectId).map(([id]) => [Number(id), all.find((t) => t.projectId === Number(id)).project.name])];
  const list = all.filter((t) =>
    (project === 'ALL' || t.projectId === project) &&
    (status === 'ALL' || t.status === status) &&
    `${t.title} ${t.code} ${t.assignee.name}`.toLowerCase().includes(q.toLowerCase()));

  const total = list.length;
  const done = list.filter((t) => t.status === 'DONE').length;
  const today = todayLocal();
  const overdue = list.filter((t) => t.status !== 'DONE' && t.due && t.due < today).length;
  const hours = list.reduce((sum, t) => sum + (t.hours || 0), 0);

  // Los mismos datos alimentan la pantalla y el PDF exportado.
  const indicators = [[total, 'TAREAS'], [`${pct(done, total)}%`, 'COMPLETADO'], [overdue, 'VENCIDAS'], [`${hours} h`, 'ESTIMADO']];
  const sections = [
    { title: 'TAREAS POR ESTADO', rows: Object.entries(statusMeta).map(([k, m]) => [m.label, list.filter((t) => t.status === k).length, total]) },
    { title: 'AVANCE POR RESPONSABLE', rows: groupBy(list, (t) => t.assignee.name).map(([name, n, d]) => [name, d, n, `${d} de ${n} hechas`]) },
    { title: 'TAREAS POR PRIORIDAD', rows: groupBy(list, (t) => t.priority).map(([p, n]) => [p, n, total]) },
  ];

  const exportPdf = async () => {
    setExporting(true);
    try {
      await exportReportPdf({
        author: user.name, date: today, indicators, sections, list,
        filters: [['Proyecto', projects.find(([k]) => k === project)[1]], ['Estado', STATUS.find(([k]) => k === status)[1]], ['Búsqueda', q.trim() || '—']],
      });
    } catch (e) { Alert.alert('No se pudo exportar', e.message); }
    finally { setExporting(false); }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <TextInput value={q} onChangeText={setQ} placeholder="Buscar tarea, código o responsable" placeholderTextColor={colors.muted} style={s.search} />
      <Text style={s.k}>PROYECTO</Text>
      <Chips options={projects} value={project} onChange={setProject} />
      <Text style={s.k}>ESTADO</Text>
      <Chips options={STATUS} value={status} onChange={setStatus} style={{ marginBottom: 8 }} />

      <View style={{ flexDirection: 'row', marginBottom: 12 }}>
        {indicators.map(([n, l]) => (
          <View key={l} style={s.stat}><Text style={s.n}>{n}</Text><Text style={s.l}>{l}</Text></View>
        ))}
      </View>

      <Button title="Exportar PDF" onPress={exportPdf} loading={exporting} style={{ marginBottom: 12 }} />

      {sections.map(({ title, rows }) => (
        <Card key={title}>
          <Text style={s.section}>{title}</Text>
          {rows.map(([label, n, of, right]) => <Bar key={label} label={label} n={n} total={of} right={right} />)}
          {!rows.length && <Text style={s.meta}>Sin datos</Text>}
        </Card>
      ))}

      <Text style={[s.section, { marginTop: 6 }]}>LISTADO ({total})</Text>
      {list.map((t) => (
        <Card key={t.id} onPress={() => navigation.navigate('ProjectsTab', { screen: 'TaskDetail', params: { id: t.id } })}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontWeight: '700', color: colors.text, flex: 1, paddingRight: 8 }}>{t.title}</Text>
            <StatusPill status={t.status} />
          </View>
          <Text style={[s.meta, { marginTop: 6 }]}>{t.project.name} · {t.assignee.name} · Vence {t.due || '—'} · {t.priority}</Text>
        </Card>
      ))}
      {!total && <Text style={{ textAlign: 'center', color: colors.muted, marginTop: 20 }}>Ninguna tarea coincide con los filtros</Text>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  search: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 6, padding: 11, marginBottom: 12 },
  k: { fontSize: 10, color: colors.muted, fontWeight: '700', letterSpacing: 1, marginBottom: 6 },
  stat: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingVertical: 12, alignItems: 'center', marginHorizontal: 3 },
  n: { fontSize: 20, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
  l: { fontSize: 8, letterSpacing: 0.8, color: colors.muted, fontWeight: '700', marginTop: 2 },
  section: { fontSize: 11, fontWeight: '800', letterSpacing: 1, color: colors.text, marginBottom: 10 },
  meta: { color: colors.muted, fontSize: 11 },
});
