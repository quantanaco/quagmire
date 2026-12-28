export interface Guide { name: string; steps: string[]; note?: string; help: string }
// Checked against each builder's own help pages on 28 December 2026.
export const guides: Record<string, Guide> = {
  wordpress: { name: 'WordPress', help: 'https://wpcode.com/docs/using-the-global-header-footer-settings', steps: [
    'In your WordPress dashboard, open Plugins, then Add New. Search for "WPCode", install it and activate it. It is free.',
    'In the left menu, open Code Snippets, then Header & Footer.',
    'Paste your code into the box called Footer.',
    'Click Save Changes. If you use a caching plugin, clear its cache.'], note: 'On WordPress.com, plugins need a plan that allows them.' },
  shopify: { name: 'Shopify', help: 'https://help.shopify.com/en/manual/online-store/themes/customizing-themes/edit-code', steps: [
    'In your Shopify admin, open Online Store, then Themes.',
    'On your current theme, open the menu with three dots and choose Duplicate. That copy is your safety net.',
    'Open the same menu again and choose Edit code. In the Layout folder, open theme.liquid.',
    'Scroll to the very end. Paste your code on a new line just above </body>.',
    'Click Save.'] },
  wix: { name: 'Wix', help: 'https://support.wix.com/en/article/wix-editor-embedding-custom-code-on-your-site', steps: [
    'In your site dashboard, open Settings, then Custom Code (under Development & integrations).',
    'Click Add Custom Code and paste your code.',
    'Name it "Site trap". Choose All pages, then Body - end.',
    'Click Apply.'], note: 'Your site must be published and have its own domain connected.' },
  squarespace: { name: 'Squarespace', help: 'https://support.squarespace.com/hc/en-us/articles/205815908-Using-code-injection', steps: [
    'Open the Code Injection panel. You can search for "code injection" in your site settings.',
    'Paste your code into the box called Footer.',
    'Click Save.'], note: 'Code Injection is included in the Core, Plus and Advanced plans, and some older ones.' },
  webflow: { name: 'Webflow', help: 'https://help.webflow.com/hc/en-us/articles/33961357265299-Custom-code-in-head-and-body-tags', steps: [
    'Open your site settings and choose Custom code.',
    'Paste your code into the Footer code box.',
    'Save, then publish your site.'], note: 'Custom code needs a paid site plan or workspace.' },
  other: { name: 'Something else', help: '', steps: [
    'Find the place in your website tool for "custom code", "footer code" or "code before </body>".',
    'Paste your code there and save.',
    'Publish your site.'], note: 'No such place? Use the "Send this to my web person" button below.' },
};
