export const chinese = navigator.language.toLowerCase().startsWith('zh');
export const t = (zh, en) => chinese ? zh : en;
document.documentElement.lang = chinese ? 'zh-CN' : 'en';
