import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';

type Entry = { id: string; date: string; title: string; fact: string; note: string; linked: boolean };
type Pattern = { id: string; name: string; understanding: string; entries: Entry[] };
type Page = 'chat' | 'mine' | 'patterns' | 'pattern' | 'entry';
const patterns: Pattern[] = [
  { id: 'meeting', name: '没人接话时，容易先怪自己', understanding: '当回应缺席时，我有时会先怀疑自己。', entries: [
    { id: 'm1', date: '12月10日', title: '会后没人接话', fact: '说完最后一句，会场很安静。', note: '我先怀疑是不是自己说错了。', linked: true },
    { id: 'm2', date: '12月03日', title: '发完消息后反复回想', fact: '发出消息后，暂时没人回复。', note: '我反复看自己发出的那句话。', linked: true },
  ] },
  { id: 'busy', name: '忙起来时，容易忽略自己的感受', understanding: '事情多时，我习惯先把手头的事做完。', entries: [
    { id: 'b1', date: '12月08日', title: '忙完才发现没休息', fact: '一下午连着做了几件事。', note: '停下来后才觉得累。', linked: true },
  ] },
];
const hint = '这段经历和之前聊过的有点像。';
const title: Record<Page, string> = { chat: 'EmotionFlow', mine: '我的', patterns: '我的模式', pattern: '模式详情', entry: '路径记录' };
const parent: Partial<Record<Page, Page>> = { patterns: 'mine', pattern: 'patterns', entry: 'pattern' };

function Action({ label, onPress, secondary = false }: { label: string; onPress: () => void; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} className={secondary ? 'rounded-xl border border-stone-300 px-4 py-3' : 'rounded-xl bg-orange-800 px-4 py-3'}>
    <Text className={secondary ? 'text-center font-semibold text-stone-800' : 'text-center font-semibold text-white'}>{label}</Text>
  </Pressable>;
}

export default function PatternJourneyPreview() {
  const [page, setPage] = useState<Page>('chat');
  const [data, setData] = useState(patterns);
  const [pid, setPid] = useState(patterns[0].id);
  const [eid, setEid] = useState('');
  const [variant, setVariant] = useState<'similar' | 'ordinary' | null>(null);
  const [input, setInput] = useState('');
  const [chatLines, setChatLines] = useState<string[]>([]);
  const [edit, setEdit] = useState<{ name: string; content: string } | null>(null);
  const [unlink, setUnlink] = useState(false);
  const pattern = data.find(item => item.id === pid);
  const entry = pattern?.entries.find(item => item.id === eid && item.linked);
  const linked = pattern?.entries.filter(item => item.linked) ?? [];
  const navigate = (next: Page) => { setEdit(null); setUnlink(false); setPage(next); };
  const send = () => {
    const message = input.trim();
    if (!message) return;
    setChatLines(lines => [...lines, message]);
    setInput('');
  };
  const save = () => {
    if (!edit || !edit.content.trim() || (page === 'pattern' && !edit.name.trim())) return;
    setData(items => items.map(item => item.id !== pid ? item : page === 'pattern'
      ? { ...item, name: edit.name.trim(), understanding: edit.content.trim() }
      : { ...item, entries: item.entries.map(row => row.id === eid ? { ...row, note: edit.content.trim() } : row) }));
    setEdit(null);
  };
  const remove = () => {
    setData(items => items.map(item => item.id !== pid ? item : { ...item, entries: item.entries.map(row => row.id === eid ? { ...row, linked: false } : row) }));
    navigate('pattern');
  };

  return <Screen>
    <View className="mx-auto w-full max-w-lg flex-1 bg-stone-50 px-4 pt-4">
      <View className="mb-3 flex-row items-center justify-between gap-3">
        {parent[page] && <Action label="返回" secondary onPress={() => { if (edit) setEdit(null); else if (unlink) setUnlink(false); else navigate(parent[page] ?? 'mine'); }} />}
        <Text accessibilityRole="header" className="flex-1 text-2xl font-bold text-stone-900">{title[page]}</Text>
        {page === 'chat' && <Action label="新对话" secondary onPress={() => { setVariant(null); setChatLines([]); setInput(''); }} />}
      </View>
      <Text className="mb-4 text-xs text-stone-600">DEV 前端演示 · 仅模拟数据 · 刷新重置</Text>
      <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerClassName="gap-3 pb-4">
        {page === 'chat' && <>
          {!variant && <><Text className="text-stone-700">选一个虚构场景查看界面。请勿输入个人内容。</Text>
            <Action label="演示：有相似经历" secondary onPress={() => setVariant('similar')} />
            <Action label="演示：无相似经历" secondary onPress={() => setVariant('ordinary')} /></>}
          {variant && <>
            <Text className="self-end rounded-2xl bg-orange-100 p-3 text-stone-900">{variant === 'similar' ? '开完会，最后那句话没人接。我还在想是不是我说错了。' : '今天下楼散了会儿步。'}</Text>
            <Text className="self-start rounded-2xl bg-white p-3 text-stone-900">{variant === 'similar' ? '会已经结束了，但没人接话的那一刻，你还在反复想。' : '今天给自己留了一点出门走走的时间。'}</Text>
            {variant === 'similar' && <Text className="px-2 text-sm text-green-800">{hint}</Text>}
          </>}
          {chatLines.map((line, index) => <Text key={index} className="self-end rounded-2xl bg-orange-100 p-3 text-stone-900">{line}</Text>)}
          {chatLines.length > 0 && <Text className="text-xs text-stone-600">模拟界面不会生成回复。</Text>}
        </>}
        {page === 'mine' && <Action label="我的模式" secondary onPress={() => navigate('patterns')} />}
        {page === 'patterns' && <>
          <Text className="text-stone-700">这些是待观察的线索，可以随时修改。</Text>
          {data.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => { setPid(item.id); navigate('pattern'); }} className="gap-2 rounded-xl border border-stone-200 bg-white p-4">
            <Text className="text-lg font-semibold text-stone-900">{item.name}</Text><Text className="text-sm text-green-800">待观察 · {item.entries.filter(row => row.linked).length} 条路径记录</Text>
          </Pressable>)}
        </>}
        {page === 'pattern' && pattern && <>
          <Text className="text-lg font-semibold text-stone-900">{pattern.name}</Text><Text className="text-green-800">待观察</Text>
          {!edit && <>
            <View className="gap-2 rounded-xl border border-stone-200 bg-white p-4"><Text className="font-semibold">当前理解</Text><Text>{pattern.understanding}</Text></View>
            <Action label="编辑模式" secondary onPress={() => setEdit({ name: pattern.name, content: pattern.understanding })} />
            <Text className="mt-2 text-lg font-semibold">这条模式的路径</Text>
            {linked.length === 0 && <Text className="text-stone-600">这个模式还没有关联的路径记录。</Text>}
            {linked.map(row => <Pressable key={row.id} accessibilityRole="button" className="gap-1 rounded-xl border border-stone-200 bg-white p-4" onPress={() => { setEid(row.id); navigate('entry'); }}>
              <Text className="text-xs text-green-800">{row.date} · 来自聊天</Text><Text className="font-semibold">{row.title}</Text>
            </Pressable>)}
          </>}
        </>}
        {page === 'entry' && entry && <>
          <Text className="text-lg font-semibold">{entry.title}</Text><Text className="text-sm text-stone-600">{entry.date} · 来自聊天</Text>
          <View className="gap-1 rounded-xl border border-stone-200 bg-white p-4"><Text className="font-semibold">当时发生了什么</Text><Text>{entry.fact}</Text></View>
          {!edit && !unlink && <>
            <View className="gap-1 rounded-xl border border-stone-200 bg-white p-4"><Text className="font-semibold">可能的关联</Text><Text>{entry.note}</Text></View>
            <Action label="编辑记录" onPress={() => setEdit({ name: '', content: entry.note })} />
            <Action label="解除关联" secondary onPress={() => setUnlink(true)} />
          </>}
          {unlink && <>
            <Text className="text-stone-700">只移除这条模式的关联，不删除原记录。</Text>
            <Action label="确认解除关联" onPress={remove} /><Action label="取消" secondary onPress={() => setUnlink(false)} />
          </>}
        </>}
        {edit && <>
          {page === 'pattern' && <TextInput accessibilityLabel="模式名称" value={edit.name} maxLength={80} onChangeText={name => setEdit({ ...edit, name })} className="rounded-xl border border-stone-300 bg-white p-3" />}
          <TextInput accessibilityLabel={page === 'pattern' ? '当前理解' : '关联说明'} value={edit.content} multiline maxLength={1000} onChangeText={content => setEdit({ ...edit, content })} className="min-h-24 rounded-xl border border-stone-300 bg-white p-3" />
          {(!edit.content.trim() || (page === 'pattern' && !edit.name.trim())) && <Text className="text-orange-800">请填写后再保存。</Text>}
          <Action label="保存修改" onPress={save} /><Action label="取消" secondary onPress={() => setEdit(null)} />
        </>}
      </ScrollView>
      {page === 'chat' && <View className="flex-row items-center gap-2 border-t border-stone-200 py-2">
        <TextInput accessibilityLabel="聊天输入" value={input} placeholder="写下虚构内容" maxLength={1000} onChangeText={setInput} onSubmitEditing={send} className="flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2" />
        <Action label="发送（模拟）" onPress={send} />
      </View>}
      {(page === 'chat' || page === 'mine') && <View className="flex-row justify-around border-t border-stone-200 py-3">
        {(['chat', 'mine'] as const).map(tab => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: page === tab }} onPress={() => navigate(tab)} className="px-6 py-2">
          <Text className={tab === page ? 'font-semibold text-orange-800' : 'text-stone-600'}>{tab === 'chat' ? '聊天' : '我的'}</Text>
        </Pressable>)}
      </View>}
    </View>
  </Screen>;
}
