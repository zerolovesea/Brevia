/** 会议列表与详情从缓存或后端填充。 */
const uiData = {
  meetings: [],
  detail: {
    transcript: [],
    refinedTranscript: [],
    summary: {},
  },
  settings: {
    cards: [
      {
        title: 'AI 功能',
        description: '配置会议纪要与 AI 笔记使用的模型。',
        action: '配置 AI 功能',
        modal: 'ai-features',
      },
      {
        title: '进阶设置',
        description: '为特定会议环境微调识别、端点检测、说话人分离和本地模型。',
        action: '配置进阶设置',
        modal: 'advanced-settings',
      },
      {
        title: '存储与隐私',
        description: '查看和管理保存在此设备上的会议录音、会议纪要与模型。',
        action: '查看本地存储',
        modal: 'storage',
      },
    ],
  },
};
