// Validate OpenAI-compatible nonstreaming responses before rendering or persisting.
export function readVisibleBailianReply(body) {
  const choice=body?.choices?.[0], message=choice?.message;
  const raw=message?.content;
  if (body?.error != null || !Array.isArray(body?.choices) || body.choices.length!==1
      || choice?.finish_reason!=='stop' || message?.role!=='assistant'
      || message.refusal || choice.content_filter_results?.filtered===true
      || message.tool_calls?.length || message.function_call
      || typeof raw!=='string' || !raw.trim() || Array.from(raw).length>900
      || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(raw)) return null;
  return Object.freeze({verdict:'complete-visible',reply:raw.trim()});
}
