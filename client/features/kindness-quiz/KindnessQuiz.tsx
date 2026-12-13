import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type Letter = 'A' | 'B' | 'C' | 'D';
const model = require('./model.cjs') as {
  options: readonly Letter[];
  questions: ReadonlyArray<readonly [string,string,string,string,string]>;
  results: Record<Letter, readonly [string,string,string,string,string,string]>;
  grade: (answers: unknown) => Letter[] | null;
};
function Choice({label,id,press,disabled=false,selected=false,solid=false}:{
  label:string; id?:string; press:()=>void; disabled?:boolean; selected?:boolean; solid?:boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} aria-pressed={selected}
    testID={id} disabled={disabled} onPress={press}
    style={[s.control,selected&&s.selected,solid&&s.solid,disabled&&s.disabled]}>
    <Text style={[s.controlText,solid&&s.solidText]}>{label}</Text>
  </Pressable>;
}
export default function KindnessQuiz({onBack,onSubmit,result=null,busy=false,backLabel='返回测试列表'}:{onBack:()=>void;backLabel?:string;onSubmit?:(answers:Letter[])=>void;result?:Letter[]|null;busy?:boolean}) {
  const [index,setIndex]=useState(0);
  const [answers,setAnswers]=useState<(Letter|null)[]>(()=>model.questions.map(()=>null));
  const [previewDone,setDone]=useState<Letter[]|null>(null);
  const advancing=useRef<number|null>(null);
  const done=onSubmit?result:previewDone;
  const q=model.questions[index];
  const last=index===model.questions.length-1;
  return <View testID="kindness-quiz" style={s.body}>
    <Text accessibilityRole="header" style={s.title}>你是哪种懂事</Text>
    {done ? <>
      <Text style={s.copy}>这是你这一次作答中比较常出现的回应方式，没有好坏。</Text>
      {done.length===2&&<Text testID="kindness-tie" style={s.copy}>这两种反应都与你这次作答吻合。</Text>}
      {done.map(letter=>{
        const [title,lead,behavior,protect,cost,action]=model.results[letter];
        return <View key={letter} testID={'kindness-result-'+letter} style={s.card}>
          <Text accessibilityRole="header" style={s.resultTitle}>{title}</Text>
          <Text style={s.quote}>{lead}</Text>
          <Text style={s.tip}>一个可以试的小动作：{action}</Text>
          {[behavior,protect,cost].map(line=><Text key={line} style={s.copy}>{line}</Text>)}
        </View>;
      })}
      <Text style={s.copy}>这是自我观察练习，不是经验证的心理量表或诊断，不能替代专业帮助。</Text>
      {!onSubmit&&<Choice label="再测一次" id="kindness-retake" press={()=>{advancing.current=null;setAnswers(model.questions.map(()=>null));setIndex(0);setDone(null);}}/>}
    </> : <>
      <Text accessibilityLiveRegion="polite" testID="kindness-progress" style={s.kicker}>{index+1} / {model.questions.length}</Text>
      <Text style={s.copy}>选最接近你第一反应的那一项。</Text>
      <Text accessibilityRole="header" style={s.resultTitle}>{q[0]}</Text>
      {model.options.map((option,i)=><Choice key={option} label={q[i+1]} id={'kindness-answer-'+option}
        selected={answers[index]===option} press={()=>setAnswers(current=>current.map((value,j)=>j===index?option:value))}/>)}
      <Choice label={last?'查看结果':'下一题'} id="kindness-next" solid disabled={busy||!answers[index]} press={()=>{
        if(!answers[index]||advancing.current===index)return;
        if(last&&onSubmit){onSubmit(answers as Letter[]);return;}
        advancing.current=index;
        if(last){const graded=model.grade(answers);if(graded)setDone(graded);}
        else setIndex(index+1);
      }}/>
      {index>0&&<Choice label="上一题" id="kindness-prev" press={()=>{advancing.current=null;setIndex(index-1);}}/>}
    </>}
    <Choice label={backLabel} id="kindness-return" press={onBack}/>
  </View>;
}
const s=StyleSheet.create({
  body:{gap:12},title:{fontSize:27,fontWeight:'700',color:'#392c24'},
  kicker:{fontSize:14,fontWeight:'700',color:'#805535'},copy:{fontSize:16,lineHeight:23,color:'#54413a'},
  resultTitle:{fontSize:20,fontWeight:'700',color:'#392c24'},quote:{fontSize:17,lineHeight:25,fontWeight:'600',color:'#593d2c'},
  card:{gap:8,backgroundColor:'#fffaf2',padding:16,borderRadius:12,borderWidth:1,borderColor:'#e5d2bf'},
  tip:{fontSize:16,lineHeight:24,backgroundColor:'#f3e7d8',color:'#49362b',padding:10,borderRadius:8},
  control:{minHeight:48,borderRadius:10,borderWidth:1,borderColor:'#d8beaa',backgroundColor:'#fffdf9',padding:12,justifyContent:'center'},
  selected:{backgroundColor:'#f4e0ca',borderColor:'#805535'},solid:{backgroundColor:'#644536',borderColor:'#644536'},
  controlText:{fontSize:16,lineHeight:22,color:'#49362b',fontWeight:'600'},solidText:{color:'#fff'},disabled:{opacity:0.45},
});
