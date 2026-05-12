// MiniMax 系统音色清单（精选 30 个常用，来自官方 https://platform.minimaxi.com/docs/faq/system-voice-id）
// 完整 327 个详见官方页面
export interface SystemVoice {
  voiceId: string;
  name: string;
  lang: string;
}

export const MINIMAX_VOICES: SystemVoice[] = [
  // 中文（普通话）女声
  { voiceId: 'female-shaonv', name: '少女', lang: '中文' },
  { voiceId: 'female-yujie', name: '御姐', lang: '中文' },
  { voiceId: 'female-chengshu', name: '成熟女性', lang: '中文' },
  { voiceId: 'female-tianmei', name: '甜美女性', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Sweet_Lady', name: '甜美女声', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Warm_Bestie', name: '温暖闺蜜', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_News_Anchor', name: '新闻女声', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Crisp_Girl', name: '清脆少女', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Soft_Girl', name: '柔和少女', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Wise_Women', name: '阅历姐姐', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Warm_Girl', name: '温暖少女', lang: '中文' },
  { voiceId: 'qiaopi_mengmei', name: '俏皮萌妹', lang: '中文' },
  { voiceId: 'wumei_yujie', name: '妩媚御姐', lang: '中文' },
  { voiceId: 'tianxin_xiaoling', name: '甜心小玲', lang: '中文' },

  // 中文（普通话）男声
  { voiceId: 'male-qn-qingse', name: '青涩青年', lang: '中文' },
  { voiceId: 'male-qn-jingying', name: '精英青年', lang: '中文' },
  { voiceId: 'male-qn-badao', name: '霸道青年', lang: '中文' },
  { voiceId: 'male-qn-daxuesheng', name: '青年大学生', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Gentleman', name: '温润男声', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Reliable_Executive', name: '沉稳高管', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Male_Announcer', name: '播报男声', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Southern_Young_Man', name: '南方小哥', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Lyrical_Voice', name: '抒情男声', lang: '中文' },
  { voiceId: 'Chinese (Mandarin)_Radio_Host', name: '电台男主播', lang: '中文' },
  { voiceId: 'junlang_nanyou', name: '俊朗男友', lang: '中文' },
  { voiceId: 'lengdan_xiongzhang', name: '冷淡学长', lang: '中文' },

  // 童声 / 卡通
  { voiceId: 'clever_boy', name: '聪明男童', lang: '中文' },
  { voiceId: 'cute_boy', name: '可爱男童', lang: '中文' },
  { voiceId: 'lovely_girl', name: '萌萌女童', lang: '中文' },
  { voiceId: 'cartoon_pig', name: '卡通猪小琪', lang: '中文' },

  // 粤语
  { voiceId: 'Cantonese_GentleLady', name: '粤语·温柔女声', lang: '粤语' },
  { voiceId: 'Cantonese_PlayfulMan', name: '粤语·活泼男声', lang: '粤语' },

  // 英文
  { voiceId: 'English_Trustworthy_Man', name: 'EN · Trustworthy Man', lang: '英文' },
  { voiceId: 'English_Graceful_Lady', name: 'EN · Graceful Lady', lang: '英文' },
  { voiceId: 'Sweet_Girl', name: 'EN · Sweet Girl', lang: '英文' },
];
