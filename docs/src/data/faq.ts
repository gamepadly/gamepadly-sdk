/**
 * Home page FAQ. One source for the visible answers (Faq.astro), the FAQPage JSON-LD (Head.astro)
 * and the Markdown version of the page (pages/[...slug].md.ts), so they can never disagree.
 * Answers allow inline <a> and <code> only.
 */
export interface FaqItem {
  q: string;
  a: string;
}

export const FAQ: Record<'en' | 'zh', FaqItem[]> = {
  en: [
    {
      q: 'What is @gamepadly/sdk?',
      a: 'An open-source (MIT) JavaScript and TypeScript library that adds controller support to web games: one API for Xbox, PlayStation, Switch Pro and other gamepads, haptics that use the best motor each controller has, DualSense adaptive triggers, and a bridge that makes an existing keyboard game playable on a controller without changing its code. It has no runtime dependencies.',
    },
    {
      q: 'How do I add controller support to a game made with an AI coding agent?',
      a: 'Give the agent this prompt: “Read https://gamepadly.com/sdk/llms.txt, then add controller support to this game with @gamepadly/sdk.” The <a href="/sdk/llms.txt">llms.txt</a> file tells the agent which API to use, how to keep keyboard controls working, and how to write a test that runs without a controller.',
    },
    {
      q: 'Do players need to install anything?',
      a: 'No. Controller input and rumble use the browser’s Gamepad API with no prompt. DualSense adaptive triggers, gyro and touchpad and Switch Pro HD Rumble need one permission dialog (WebHID) in desktop Chrome or Edge. Only the optional DualSense speaker and 4-channel haptics on Windows can use a companion app, and games never require it.',
    },
    {
      q: 'Which controllers and browsers are supported?',
      a: 'Xbox controllers (including impulse triggers in Chrome and Edge), DualSense and DualSense Edge, the Switch Pro Controller, and any other controller the browser exposes through the Gamepad API. Verified on real hardware so far: Windows with Chrome and Edge. macOS, Linux, Firefox, Safari and mobile browsers are implemented but not yet verified. See the <a href="/sdk/compatibility">compatibility matrix</a>.',
    },
    {
      q: 'Does it work with Three.js, Phaser, PixiJS or React?',
      a: 'Yes. The SDK does not depend on a framework: you read input once per frame from whatever loop you already have. In React, create the hub in <code>useEffect</code> and call <code>dispose()</code> in its cleanup.',
    },
    {
      q: 'How do I test controller support without a controller?',
      a: '<code>createMockPlayerHandle()</code> from <code>@gamepadly/sdk/game</code> is a fake controller whose buttons and sticks you set in code. Tests run in Vitest or Jest in plain Node. See <a href="/sdk/start/add-controller#7-test-it-without-a-controller">the test example</a>.',
    },
    {
      q: 'Is it free?',
      a: 'Yes. MIT licensed, no account, no API key, no server. It runs entirely in the player’s browser.',
    },
  ],
  zh: [
    {
      q: '@gamepadly/sdk 是什么？',
      a: '一个开源（MIT）的 JavaScript / TypeScript 库，用来给网页游戏加手柄支持：Xbox、PlayStation、Switch Pro 和其他手柄共用一套 API；震动会自动选用每只手柄最好的马达；支持 DualSense 自适应扳机；还有一个桥接模块，能让现成的键盘游戏直接用手柄玩，不用改游戏代码。没有任何运行时依赖。',
    },
    {
      q: '用 AI 写的游戏，怎么加手柄支持？',
      a: '把这句提示词发给你的编程 Agent：“阅读 https://gamepadly.com/sdk/llms.txt，然后用 @gamepadly/sdk 给这个游戏加上手柄支持。”<a href="/sdk/llms.txt">llms.txt</a> 会告诉 Agent 该用哪个 API、怎样保留键盘操作，以及怎样写一个不需要手柄也能跑的测试。',
    },
    {
      q: '玩家需要安装什么吗？',
      a: '不需要。手柄输入和震动走浏览器自带的 Gamepad API，没有任何弹窗。DualSense 自适应扳机、陀螺仪、触控板和 Switch Pro HD 震动，需要在桌面版 Chrome 或 Edge 里授权一次（WebHID）。只有 Windows 上可选的 DualSense 扬声器和四声道触觉可以借助伴侣程序，游戏永远不会强制要求它。',
    },
    {
      q: '支持哪些手柄和浏览器？',
      a: 'Xbox 手柄（在 Chrome 和 Edge 中支持扳机震动）、DualSense 和 DualSense Edge、Switch Pro 手柄，以及浏览器通过 Gamepad API 识别到的其他手柄。目前已在真机上实测：Windows + Chrome / Edge。macOS、Linux、Firefox、Safari 和手机浏览器已实现、尚未实测。详见<a href="/sdk/compatibility">兼容性矩阵</a>。',
    },
    {
      q: '能和 Three.js、Phaser、PixiJS 或 React 一起用吗？',
      a: '可以。SDK 不依赖任何框架：在你已有的游戏循环里每帧读一次输入即可。在 React 里，在 <code>useEffect</code> 中创建 hub，并在清理函数里调用 <code>dispose()</code>。',
    },
    {
      q: '没有手柄，怎么测试手柄功能？',
      a: '<code>@gamepadly/sdk/game</code> 里的 <code>createMockPlayerHandle()</code> 是一只“假手柄”，按键和摇杆都可以在代码里设置。测试在 Vitest 或 Jest 中用普通 Node 环境就能跑。见<a href="/sdk/zh/start/add-controller#7-不用手柄测试">测试示例</a>。',
    },
    {
      q: '收费吗？',
      a: '免费。MIT 协议，不需要账号、API Key 或服务器，完全在玩家的浏览器里运行。',
    },
  ],
};

/** Plain text for JSON-LD and Markdown. */
export const faqText = (html: string) =>
  html.replace(/<code>(.*?)<\/code>/g, '`$1`').replace(/<a href="([^"]+)">(.*?)<\/a>/g, '$2').replace(/<[^>]+>/g, '');

/** Markdown with links resolved to absolute URLs. */
export const faqMarkdown = (items: FaqItem[], heading: string) =>
  [
    `## ${heading}`,
    ...items.map(
      ({ q, a }) =>
        `### ${q}\n\n${a
          .replace(/<code>(.*?)<\/code>/g, '`$1`')
          .replace(/<a href="(\/[^"]*)">(.*?)<\/a>/g, '[$2](https://gamepadly.com$1)')
          .replace(/<a href="([^"]+)">(.*?)<\/a>/g, '[$2]($1)')}`
    ),
  ].join('\n\n');
