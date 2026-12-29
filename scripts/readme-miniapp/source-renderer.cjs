// Real native compiler VDOM + browser adapter; this is not the WeChat runtime.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clone = value => JSON.parse(JSON.stringify(value));

function createRenderer(root, compiler) {
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json')));
  const evidence = new Map(), definitions = new Map(), resources = new Set();
  const read = file => {
    const absolute = path.resolve(root, file), source = fs.readFileSync(absolute, 'utf8');
    evidence.set(path.relative(root, absolute).replaceAll(path.sep, '/'), source);
    return source;
  };
  read('app.json');
  const templates = fs.readdirSync(root, { recursive: true }).filter(file => /\.(wxml|wxs)$/.test(file) && !/^(tests|node_modules)\//.test(file)).sort();
  templates.forEach(read);
  const result = spawnSync(compiler, templates, { cwd: root, encoding: 'utf8', maxBuffer: 32e6 });
  if (result.status !== 0) throw Error('WXML compilation failed: ' + (result.error || result.stderr));
  const context = vm.createContext({ window: { __webview_engine_version__: .02 }, console });
  vm.runInContext(result.stdout, context);
  function native(file, data) {
    context.fixture = JSON.stringify(data);
    return context.$gwx(file)(vm.runInContext('JSON.parse(fixture)', context));
  }

  // Capture declarations. No onLoad/onShow/attached/network lifecycle is run.
  const metrics = { windowWidth: 390, windowHeight: 844, statusBarHeight: 44, pixelRatio: 2, platform: 'devtools', SDKVersion: '3.0.0' };
  const unavailable = name => () => { throw Error('Preview cannot call wx.' + String(name)); };
  global.wx = new Proxy({
    getSystemInfoSync: () => metrics, getWindowInfo: () => metrics,
    getDeviceInfo: () => metrics, getAppBaseInfo: () => metrics, getStorageSync: () => '',
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    getMenuButtonBoundingClientRect: () => ({ top: 48, right: 378, width: 88, height: 32, bottom: 80, left: 290 }),
  }, { get: (target, key) => target[key] || unavailable(key) });
  global.getApp = () => ({
    globalData: {}, getUserInfo: () => null,
    getAiTeacher: () => require(path.join(root, 'utils/ai-teacher-408')),
    getRecallFlip: () => require(path.join(root, 'utils/recall-flip')),
  });
  global.Behavior = value => value;
  function definition(file) {
    if (definitions.has(file)) return definitions.get(file);
    let found;
    global.Page = global.Component = value => { found = value; };
    read(file + '.js');
    require(path.join(root, file + '.js'));
    if (!found) throw Error('No Page/Component declaration in ' + file);
    definitions.set(file, found);
    return found;
  }
  function config(file) {
    return fs.existsSync(path.join(root, file + '.json')) ? JSON.parse(read(file + '.json')) : {};
  }
  function componentData(file, attrs) {
    const def = definition(file), props = {};
    for (const [name, spec] of Object.entries(def.properties || {})) {
      props[name] = spec.value ?? (spec.type === Boolean ? false : spec.type === Array ? [] : spec.type === Object ? null : spec.type === Number ? 0 : '');
    }
    const data = { ...clone(props), ...clone(def.data || {}) };
    for (const [key, value] of Object.entries(attrs)) data[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
    if (file.endsWith('premium-nav')) Object.assign(data, { statusBarHeight: 44, navHeight: 88, contentHeight: 44, menuRight: 12, menuWidth: 88 });
    const instance = { data, properties: data, setData: patch => Object.assign(data, patch), triggerEvent() {}, ...def.methods };
    if (file.endsWith('quiz-runner')) {
      instance._switchTargetIndex = null;
      def.observers['currentQuestion, answerState'].call(instance, data.currentQuestion, data.answerState);
    }
    if (file.endsWith('formula-card/index') && data.card?.id) def.properties.card.observer.call(instance, data.card, null);
    if (file.endsWith('wrong-detail-layout/index')) data.heading = require(path.join(root, 'subpackages/study/utils/question-heading')).questionHeading(data.question);
    if (file.endsWith('history-preview/index')) def.observers['items, total, expanded'].call(instance);
    return data;
  }
  function localUrl(url, file) {
    if (!url || /^data:/.test(url)) return url || '';
    if (/^https?:/.test(url)) throw Error('Remote media is forbidden in preview: ' + url);
    const absolute = url.startsWith('/') ? path.join(root, url) : path.resolve(root, path.dirname(file), url);
    if (!fs.existsSync(absolute)) throw Error('Missing preview resource: ' + absolute);
    resources.add(path.relative(root, absolute).replaceAll(path.sep, '/'));
    return pathToFileURL(absolute).href;
  }
  function css(file, component = false) {
    if (!fs.existsSync(path.join(root, file))) return '';
    return read(file)
      .replace(/@import\s+['"]([^'"]+)['"];?/g, (_, name) => css(path.join(path.dirname(file), name), component))
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (_, quote, url) => 'url("' + localUrl(url, file) + '")')
      .replace(/(?<![.\w-])page(?=\s*[{,])/g, component ? ':scope' : 'body')
      .replace(/:host\b/g, ':scope')
      .replace(/(?<![.\w-])(view|text|image)(?=[\s.>+~:{,#\[])/g, name => ({ view: 'div', text: 'span', image: 'img' })[name])
      .replace(/([\d.]+)rpx/g, (_, number) => Number(number) * 390 / 750 + 'px');
  }
  function rich(nodes) {
    if (typeof nodes === 'string') return nodes;
    return (nodes || []).map(node => {
      if (node.type === 'text') return escape(node.text);
      const tag = /^[a-z][a-z0-9-]*$/.test(node.name || '') ? node.name : 'span';
      const attrs = Object.entries(node.attrs || {}).filter(([name]) => ['class', 'style'].includes(name)).map(([key, value]) => ' ' + key + '="' + escape(value) + '"').join('');
      return '<' + tag + attrs + '>' + rich(node.children) + '</' + tag + '>';
    }).join('');
  }
  function render(file, overrides) {
    const pageConfig = config(file), styles = [css('app.wxss'), css(file + '.wxss')];
    const components = new Set(), unsupported = new Set();
    const data = { ...clone(definition(file).data || {}), ...overrides };
    function html(node, owner, slots = {}) {
      if (node == null) return '';
      if (typeof node !== 'object') return escape(node);
      const attrs = node.attr || {}, tag = String(node.tag || '').replace(/^wx-/, '');
      if (attrs.hidden === true || attrs.hidden === 'true') return '';
      if (['page', 'virtual', 'block'].includes(tag)) return (node.children || []).map(child => html(child, owner, slots)).join('');
      if (tag === 'slot') return slots[attrs.name || 'default'] || '';
      if (['page-meta', 'page-container', 'root-back-guard', 'shared-card-transition'].includes(tag)) return '';
      if (['motion-sheet', 'submit-loading', 'app-dialog', 'submit-confirm', 'notification-reader'].includes(tag) && !attrs.show && !attrs.visible) return '';
      const mapping = { ...(app.usingComponents || {}), ...(config(owner).usingComponents || {}) };
      if (mapping[tag]) {
        const target = mapping[tag].startsWith('/') ? mapping[tag].slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(owner), mapping[tag]));
        const innerSlots = {};
        for (const child of node.children || []) {
          const name = child.attr?.slot || 'default';
          innerSlots[name] = (innerSlots[name] || '') + html(child, owner, slots);
        }
        const id = target.replace(/[^a-z0-9]/gi, '_');
        if (!components.has(target)) {
          components.add(target);
          styles.push('@scope ([data-component="' + id + '"]) { ' + css(target + '.wxss', true) + ' }');
        }
        return '<div data-component="' + id + '" class="' + escape(attrs.class || '') + '" style="display:contents">' + html(native(target + '.wxml', componentData(target, attrs)), target, innerSlots) + '</div>';
      }
      const mapped = ({ view: 'div', text: 'span', image: 'img', button: 'button', input: 'input', slider: 'input', textarea: 'textarea', canvas: 'canvas', 'rich-text': 'div' })[tag] || tag;
      if (!/^(div|span|img|button|input|textarea|canvas|scroll-view|swiper|swiper-item|picker|radio-group|radio|label|checkbox|checkbox-group|movable-area|movable-view|cover-view|cover-image|progress|switch)$/.test(mapped)) unsupported.add(tag);
      let attributes = ' class="' + escape(attrs.class || attrs.readerClass || '') + '" style="' + escape(attrs.style || '') + '"';
      if (tag === 'slider') attributes += ' type="range"';
      for (const name of ['id', 'size', 'placeholder', 'value']) if (attrs[name] != null) attributes += ' ' + name + '="' + escape(attrs[name]) + '"';
      if (attrs.disabled) attributes += ' disabled';
      if (tag === 'image') attributes += ' src="' + escape(localUrl(attrs.src, owner)) + '" data-mode="' + escape(attrs.mode || 'scaleToFill') + '"';
      if (['img', 'input'].includes(mapped)) return '<' + mapped + attributes + '>';
      const children = tag === 'rich-text' ? rich(attrs.nodes) : (node.children || []).map(child => html(child, owner, slots)).join('');
      return '<' + mapped + attributes + '>' + children + '</' + mapped + '>';
    }
    const markup = html(native(file + '.wxml', data), file);
    const nativeNavigation = pageConfig.navigationStyle !== 'custom';
    const title = pageConfig.navigationBarTitleText ?? app.window.navigationBarTitleText;
    const nav = nativeNavigation ? '<div class="preview-native-nav" style="background:' + escape(pageConfig.navigationBarBackgroundColor || app.window.navigationBarBackgroundColor) + '"><span>‹</span><b>' + escape(title) + '</b></div>' : '';
    const document = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>' + fs.readFileSync(path.join(__dirname, 'runtime.css'), 'utf8') + styles.join('\n') + '</style><body style="padding-top:' + (nativeNavigation ? 88 : 0) + 'px;background:' + escape(pageConfig.backgroundColor || '#fff') + '">' + nav + markup + '<div class="preview-status">9:41 <span>▮▮▮　⌁　▰</span></div><div class="preview-capsule">••• <i></i><b></b></div></body></html>';
    if (unsupported.size) throw Error('Unsupported native tags in ' + file + ': ' + [...unsupported]);
    return { document, components: [...components], nativeNavigation };
  }
  return { app, render, definition, evidence, resources, templateCount: templates.length, compilerBytes: result.stdout.length };
}
module.exports = { createRenderer, escape };
