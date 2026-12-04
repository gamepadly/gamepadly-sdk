/** Home page calls to action, shared by HomeActions.astro and the Markdown version of the page. */
export interface HomeAction {
  text: string;
  href: string;
}

export const HOME_ACTIONS: Record<'en' | 'zh', [HomeAction, HomeAction, HomeAction]> = {
  en: [
    { text: 'Add a controller in 5 minutes', href: '/sdk/start/add-controller' },
    { text: 'Use with an AI agent', href: '/sdk/start/ai-agents' },
    { text: 'GitHub', href: 'https://github.com/gamepadly/gamepadly-sdk' },
  ],
  zh: [
    { text: '5 分钟接入手柄', href: '/sdk/zh/start/add-controller' },
    { text: '配合 AI Agent 使用', href: '/sdk/zh/start/ai-agents' },
    { text: 'GitHub', href: 'https://github.com/gamepadly/gamepadly-sdk' },
  ],
};
