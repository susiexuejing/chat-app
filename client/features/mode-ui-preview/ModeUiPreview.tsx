import React, { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';

const ink = '#30241d', paper = '#f8f4ef', border = '#e6d9ca';
const hint = '#6c5949', orange = '#a4421e', green = '#456044';
const loginHint = '先去登录／注册，然后才能看到你的模式。';
const emptyHint = '你现在还没有产生任何模式哦，尝试去聊天，看看你的模式吧。';
type Entry = { id: string; date: string; title: string; summary: string; detail?: string; kind: '聊天整理' | '练习记录' };
type Mode = { id: string; name: string; active: boolean; entries: Entry[]; exercise: { title: string; if: string; then: string; steps: [string, string, string] } };
type Page = 'me' | 'list' | 'detail' | 'edit' | 'journal';
type Persona = 'sample' | 'empty' | 'guest' | 'no-paths';
const chat = (id: string, date: string, title: string, summary: string, detail: string): Entry =>
  ({ id, date, title, summary, detail, kind: '聊天整理' });
const initialModes: Mode[] = [
  { id: 'facts', name: '事情没说清时，会先怪自己', active: false, entries: [
    chat('discussion-1','2026-12-27','分享计划时话题被岔开','聊了分享计划后没来得及说完的那一刻。后来发现，话题被打断，不等于自己的想法不好。','这次想试着把实际发生的事和对它的解释分开，再决定要不要补说。'),
    chat('discussion-2','2026-12-22','发出的消息迟迟没回','聊了等回复时反复检查措辞的习惯，也记下了一个提醒：先区分已知的事和自己的猜测。','当时能确定的是消息还没收到回复；对方为什么没回，暂时不知道。'),
    chat('discussion-3','2026-12-16','会上提议后短暂冷场','聊了自己是怎么从「没人接话」想到「是不是我说错了」。','下次可以先停一下，再问大家想不想继续讨论这个提议。'),
  ], exercise: { title:'把事实和猜测分开', if:'我又想到「是不是我说错了」', then:'写一句已知的事实，再写一句还不确定的事。', steps:[
    '写下你看到或听到的一件事。','另起一行，写下你对它的猜测。','如果想弄清楚，再问一个具体问题。',
  ] } },
  { id: 'pause', name: '忙起来时，会把休息往后推', active: false, entries: [
    chat('discussion-4','2026-12-23','改完计划后才想起吃饭','聊了忙起来经常顾不上吃饭，想给自己留一点停顿。','先留一点时间判断自己是不是饿了，再决定要不要开始下一件事。'),
    chat('discussion-5','2026-12-19','连做两件事没休息','聊了把一天排得很满时，怎么察觉到累。','可以从两件事的交接处开始，先停一分钟。'),
  ], exercise: { title:'给自己留一分钟', if:'我刚忙完一件事', then:'先停一分钟，喝口水或走几步。', steps:[
    '忙完一件事先停下来。','喝口水或走几步。','留意现在还想不想马上开始下一件事。',
  ] } },
];

function beijingDate(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const find = (key: string) => parts.find(part => part.type === key)?.value;
  return `${find('year')}-${find('month')}-${find('day')}`;
}
function dateText(date: string) {
  const [year, month, day] = date.split('-');
  return `${year}年${Number(month)}月${Number(day)}日`;
}
function Action({ label, run, tone = 'plain', disabled = false, id }: { label: string; run: () => void; tone?: 'green' | 'orange' | 'plain'; disabled?: boolean; id?: string }) {
  return <Pressable testID={id} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={run}
    style={({pressed}) => [styles.action, tone === 'green' && styles.primaryGreen, tone === 'orange' && styles.primaryOrange, disabled ? styles.disabled : pressed && styles.pressed]}>
    <Text style={[styles.actionText, tone !== 'plain' && styles.onSolid, disabled && styles.disabledText]}>{label}</Text>
  </Pressable>;
}
function Badge({ active }: { active: boolean }) {
  return <Text style={[styles.badge, active && styles.activeBadge]}>{active ? '练习中' : '观察中'}</Text>;
}
function Steps({ steps }: { steps: Mode['exercise']['steps'] }) {
  return <View style={styles.steps}>{steps.map((step, index) =>
    <Text key={step} style={styles.body}>{index + 1}. {step}</Text>
  )}</View>;
}

export default function ModeUiPreview({ onExit }: { onExit?: () => void } = {}) {
  const embedded = Boolean(onExit);
  const [modes, setModes] = useState(() => [...initialModes, { ...initialModes[1], id: 'empty', name: '试着留一点停顿', entries: [] }]);
  const [persona, setPersona] = useState<Persona>('sample');
  const [page, setPage] = useState<Page>(onExit ? 'list' : 'me');
  const [selected, setSelected] = useState<string>();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const [journalDate, setJournalDate] = useState('');
  const currentModes = persona === 'sample' ? modes.filter(item => item.id !== 'empty') : persona === 'no-paths' ? modes.filter(item => item.id === 'empty') : [];
  const mode = currentModes.find(item => item.id === selected);
  const rows = mode?.entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.i - a.i)
    .map(({ entry }) => entry) ?? [];
  const update = (id: string, transform: (item: Mode) => Mode) => setModes(items => items.map(item => item.id === id ? transform(item) : item));
  const toList = () => { setSaved(false); setExpanded(undefined); setPage('list'); };
  const closeJournal = () => { setNote(''); setPage('detail'); };
  const changePersona = (next: Persona) => {
    setPersona(next); setSelected(undefined); setExpanded(undefined); setSaved(false); setNote(''); setName(''); setPage('list');
  };
  function openJournal(current: Mode) {
    if (!current.active) update(current.id, item => ({...item, active: true}));
    setJournalDate(beijingDate(new Date())); setNote(''); setSaved(false); setPage('journal');
  }
  function saveJournal(current: Mode) {
    if (!note.trim() || !journalDate) return;
    const summary = note.trim();
    closeJournal(); setSaved(true);
    update(current.id, item => ({...item, entries: [...item.entries, {
      id: `practice-${item.entries.length}`, date: journalDate, kind: '练习记录', title: item.exercise.title, summary,
    }]}));
  }
  const labels: Record<Page, string> = { me: '我的', list: '我的模式', detail: '模式详情', edit: '编辑模式', journal: '今天的练习' };
  const back = page === 'list' ? (onExit ?? (() => setPage('me'))) : page === 'detail' ? toList : page === 'journal' ? closeJournal : () => setPage('detail');
  const content = <>
        {!embedded && (page === 'me' || page === 'list') && <View style={styles.previewControls}>
          <Text style={styles.small}>预览状态</Text>
          <View style={styles.row}>
            {([['sample','有模式'],['empty','无模式'],['guest','未登录'],['no-paths','无路径']] as const).map(([key, label]) =>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: persona === key }} key={key} onPress={() => changePersona(key)} style={[styles.previewChip, persona === key && styles.selectedChip]}><Text style={styles.small}>{label}</Text></Pressable>
            )}
          </View>
        </View>}
        {page === 'me' && <Action id="open-my-modes" label="我的模式" run={toList} />}
        {page === 'list' && (currentModes.length === 0 ?
          <Text testID="mode-preview-empty" style={styles.body}>{persona === 'guest' ? loginHint : emptyHint}</Text> : <>
          <Text style={styles.body}>这些是可以慢慢观察的线索，不是给你贴的标签。</Text>
          {currentModes.map((item, i) => <Pressable key={item.id} testID={`mode-${item.id}`} accessibilityRole="button"
            accessibilityLabel={`${item.name}，${item.active ? '练习中' : '观察中'}，${item.entries.length} 条路径`}
            onPress={() => {setSelected(item.id); setSaved(false); setExpanded(undefined); setPage('detail');}}
            style={[styles.card, styles.modeCard]}>
            <View style={[styles.icon, i % 2 === 1 && styles.warmIcon]}><Ionicons name="leaf-outline" size={19} color={i % 2 ? orange : green}/></View>
            <View style={styles.modeTitleGroup}><Text style={styles.cardTitle}>{item.name}</Text><View style={styles.meta}><Badge active={item.active}/><Text style={styles.small}>{item.entries.length} 条路径</Text></View></View>
            <Ionicons name="chevron-forward" color={hint} size={17}/>
          </Pressable>)}
        </>)}
        {page === 'detail' && mode && <>
          <Text accessibilityRole="header" style={styles.title}>{mode.name}</Text><Badge active={mode.active} />
          <View style={styles.exerciseCard}>
            <Text style={styles.greenLabel}>我的练习</Text>
            <Text style={styles.cardTitle}>{mode.exercise.title}</Text>
            <Text style={styles.body}>如果：{mode.exercise.if}。</Text><Text style={styles.body}>那么：{mode.exercise.then}</Text>
            <Steps steps={mode.exercise.steps}/>
            {mode.active ? <View style={styles.row}><Action label="暂停练习" run={() => {setSaved(false); update(mode.id, item => ({...item, active:false}));}}/><Action label="记录今天" tone="green" run={() => openJournal(mode)}/></View>
              : <Action label="开始练习" tone="green" run={() => openJournal(mode)}/>}
          </View>
          {saved && <Text accessibilityLiveRegion="polite" style={styles.success}>✓ 已保存到这个模式的路径</Text>}
          <View style={styles.pathHeading}><Text accessibilityRole="header" style={styles.cardTitle}>路径记录</Text><Text style={styles.small}>{rows.length} 条 · 最近在前</Text></View>
          {rows.length === 0 && <Text style={styles.body}>这个模式还没有路径。</Text>}
          <View style={styles.timeline}>{rows.map(entry => <View key={entry.id} style={styles.timelineRow}>
            <View style={[styles.dot, entry.kind === '练习记录' && styles.greenDot]} />
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === entry.id }} onPress={() => setExpanded(value => value === entry.id ? undefined : entry.id)}
              testID={`path-${entry.id}`} style={[styles.card, styles.timelineCard, entry.kind === '练习记录' && styles.practiceCard]}>
              <View style={styles.pathHeading}><Text style={styles.date}>{dateText(entry.date)}</Text><Text style={[styles.tag, entry.kind === '练习记录' && styles.practiceTag]}>{entry.kind}</Text></View>
              <View style={styles.pathHeading}><Text style={[styles.cardTitle, styles.wrapTitle]}>{entry.title}</Text><Ionicons name={expanded === entry.id ? 'chevron-up' : 'chevron-down'} size={15} color={hint}/></View>
              <Text style={styles.body} numberOfLines={expanded === entry.id ? undefined : 2}>{entry.summary}</Text>
              {expanded === entry.id && entry.detail && <Text style={styles.pathDetail}>{entry.detail}</Text>}
            </Pressable>
          </View>)}</View>
        </>}
        {page === 'edit' && mode && <>
          <Text style={styles.cardTitle}>模式名称</Text>
          <TextInput accessibilityLabel="模式名称" testID="mode-name" value={name} onChangeText={setName} maxLength={80} style={styles.input}/>
          <Text style={styles.body}>用自己的话修改名称。该模式下的路径不会改变。</Text>
          <View style={styles.row}><Action label="取消" run={() => setPage('detail')}/><Action label="保存" tone="orange" disabled={!name.trim()} run={() => {
            if (!name.trim()) return;
            update(mode.id, item => ({...item, name:name.trim()})); setPage('detail');
          }}/></View>
        </>}
        {page === 'journal' && mode && <>
          <Text style={styles.date}>{dateText(journalDate)} <Text style={styles.small}>练习日期</Text></Text>
          <Text accessibilityRole="header" style={styles.title}>{mode.exercise.title}</Text>
          <Steps steps={mode.exercise.steps} />
          <Text style={styles.cardTitle}>今天你做了什么？</Text>
          <TextInput accessibilityLabel="今天你做了什么？" testID="practice-note" value={note} onChangeText={setNote}
            placeholder="只写实际做过的事，一两句就好。" placeholderTextColor={hint} multiline maxLength={1000}
            style={[styles.input, styles.textarea]}/>
          <View style={styles.row}><Action label="先不记" run={closeJournal}/><Action label="保存记录" tone="green" disabled={!note.trim()} run={() => saveJournal(mode)}/></View>
          <Text style={styles.body}>保存到这个模式的路径，不改变原来的聊天记录。</Text>
        </>}
    {embedded && page === 'list' && <Text style={styles.small}>测试数据</Text>}
  </>;
  const frame = <View testID="ef404-mode-experience" style={[styles.frame, embedded && styles.embeddedFrame]}>
      {!embedded && <View style={styles.previewRibbon}><Text style={styles.ribbonText}>EF-404 · 隔离 UI 预览</Text><Text style={styles.ribbonText}>虚构示例 · 未连接服务</Text></View>}
      <View style={styles.header}>
        {page === 'me' ? <View style={styles.headerEdge} /> : <Pressable accessibilityRole="button" accessibilityLabel={embedded && page === 'list' ? '返回我的' : '返回'} testID="mode-preview-back" onPress={back} style={styles.headerEdge}><Ionicons name="chevron-back" size={20} color={ink} /></Pressable>}
        <Text accessibilityRole="header" style={styles.navTitle}>{labels[page]}</Text>
        {page === 'detail' && mode ? <Pressable accessibilityRole="button" onPress={() => { setName(mode.name); setPage('edit'); }} style={styles.headerEdge}><Text style={styles.editLink}>编辑</Text></Pressable> : <View style={styles.headerEdge}/>}
      </View>
      {embedded ? <View key={page} style={styles.content}>{content}</View> :
        <ScrollView key={page} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{content}</ScrollView>}
    </View>;
  return embedded ? frame : <Screen backgroundColor={paper}>{frame}</Screen>;
}
const styles = StyleSheet.create({
  frame:{ width:'100%', maxWidth:520, alignSelf:'center', flex:1, backgroundColor:paper },
  embeddedFrame:{ flex:undefined },
  previewRibbon:{ paddingHorizontal:16, paddingVertical:8, backgroundColor:'#eaf0e4', flexDirection:'row', justifyContent:'space-between', flexWrap:'wrap', gap:4 },
  ribbonText:{ color:green, fontSize:11, fontWeight:'600' },
  header:{ minHeight:52, flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginHorizontal:16, borderBottomWidth:1, borderColor:border },
  headerEdge:{ width:48, height:44, alignItems:'center', justifyContent:'center' },
  navTitle:{ color:ink, fontSize:17, fontWeight:'700' },
  editLink:{ color:orange, fontWeight:'700', fontSize:14 },
  content:{ paddingHorizontal:16, paddingTop:16, paddingBottom:28, gap:11 },
  previewControls:{ borderBottomWidth:1, borderColor:border, paddingBottom:10, gap:5, alignItems:'flex-start' },
  previewChip:{ minHeight:36, minWidth:60, justifyContent:'center', alignItems:'center', paddingHorizontal:9, borderWidth:1, borderColor:border, borderRadius:9 },
  selectedChip:{ backgroundColor:'#e6eddf', borderColor:'#abc1a2' },
  row:{ flexDirection:'row', flexWrap:'wrap', gap:8 },
  title:{ color:ink, fontSize:23, lineHeight:30, fontWeight:'800' },
  cardTitle:{ color:ink, fontSize:15, lineHeight:21, fontWeight:'700' },
  wrapTitle:{ flex:1 },
  body:{ color:hint, fontSize:13, lineHeight:19 },
  small:{ color:hint, fontSize:12, lineHeight:16 },
  card:{ padding:12, borderWidth:1, borderColor:border, borderRadius:13, backgroundColor:'#fcf9f5' },
  modeCard:{ flexDirection:'row', alignItems:'center', gap:11, minHeight:74 },
  modeTitleGroup:{ flex:1, gap:5 },
  icon:{ width:36, height:36, borderRadius:10, backgroundColor:'#e6ecdf', alignItems:'center', justifyContent:'center' },
  warmIcon:{ backgroundColor:'#f5e2cf' },
  meta:{ flexDirection:'row', alignItems:'center', flexWrap:'wrap', gap:6 },
  badge:{ alignSelf:'flex-start', overflow:'hidden', borderRadius:10, paddingVertical:3, paddingHorizontal:8, backgroundColor:'#e3eadc', color:green, fontSize:11, fontWeight:'600' },
  activeBadge:{ backgroundColor:'#f5deca', color:'#8b401e' },
  exerciseCard:{ padding:12, gap:5, borderWidth:1, borderColor:'#e9d9c8', borderRadius:13, backgroundColor:'#f9efe4' },
  greenLabel:{ color:green, fontSize:12, fontWeight:'700' },
  steps:{ gap:3, paddingVertical:5 },
  action:{ minHeight:44, borderWidth:1, borderColor:'#c9a98e', backgroundColor:'#fcf8f3', borderRadius:10, flexGrow:1, flexBasis:0, paddingHorizontal:9, justifyContent:'center', alignItems:'center' },
  primaryGreen:{ backgroundColor:green, borderColor:green },
  primaryOrange:{ backgroundColor:orange, borderColor:orange },
  disabled:{ backgroundColor:'#ede5dc', borderColor:border },
  actionText:{ color:ink, fontSize:14, fontWeight:'700', textAlign:'center' },
  onSolid:{ color:'#fff' }, disabledText:{ color:hint }, pressed:{ opacity:0.75 },
  pathHeading:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:8 },
  timeline:{ marginLeft:4, borderLeftWidth:1, borderColor:border, paddingLeft:11, gap:7 },
  timelineRow:{ position:'relative' },
  dot:{ position:'absolute', width:7, height:7, borderRadius:4, top:15, left:-15, backgroundColor:orange },
  greenDot:{ backgroundColor:green },
  timelineCard:{ gap:4 },
  date:{ color:orange, fontSize:12, fontWeight:'700' },
  tag:{ color:'#764b2e', backgroundColor:'#f4e8dc', fontSize:10, paddingHorizontal:6, paddingVertical:3, borderRadius:8, overflow:'hidden' },
  practiceTag:{ color:green, backgroundColor:'#e3eadc' },
  practiceCard:{ backgroundColor:'#f1f4ec', borderColor:'#d8e3d1' },
  pathDetail:{ color:ink, fontSize:13, lineHeight:19, borderTopWidth:1, borderColor:border, paddingTop:6, marginTop:3 },
  success:{ padding:9, borderRadius:8, backgroundColor:'#e3eadc', color:green, fontSize:13, fontWeight:'700' },
  input:{ borderWidth:1, borderColor:'#d6bea9', borderRadius:12, backgroundColor:'#fffcf8', padding:11, minHeight:46, color:ink, fontSize:15 },
  textarea:{ minHeight:138, textAlignVertical:'top' },
});
