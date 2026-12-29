export interface ThemeMetaConfig {
  themeColor: string;
  rootBg: string;
  statusBarStyle: 'black-translucent' | 'default';
  colorScheme: 'dark' | 'light';
}

export function resolveInitialTheme(
  saved: string | null,
  systemPrefersDark: boolean
): boolean {
  if (saved === 'dark') return true;
  if (saved === 'light') return false;
  return systemPrefersDark;
}

export function getThemeMetaConfig(isDark: boolean): ThemeMetaConfig {
  if (isDark) {
    return {
      themeColor: '#13161E',
      rootBg: '#0C0E13',
      statusBarStyle: 'black-translucent',
      colorScheme: 'dark',
    };
  }
  return {
    themeColor: '#FFFFFF',
    rootBg: '#F7F7F6',
    statusBarStyle: 'default',
    colorScheme: 'light',
  };
}

export function applyThemeToDocument(doc: Document, isDark: boolean): void {
  const config = getThemeMetaConfig(isDark);
  const root = doc.documentElement;
  root.classList.toggle('dark', isDark);
  root.style.colorScheme = config.colorScheme;
  root.style.backgroundColor = config.rootBg;

  const head = doc.head;
  if (!head) return;

  // Replace the theme-color meta node rather than only mutating its attribute so
  // WebKit / iOS Safari immediately repaints top chrome on dynamic switches.
  const existingThemeMeta = head.querySelector('meta[name="theme-color"]');
  if (existingThemeMeta) {
    if (existingThemeMeta.getAttribute('content') !== config.themeColor) {
      const replacement = doc.createElement('meta');
      replacement.setAttribute('name', 'theme-color');
      replacement.setAttribute('content', config.themeColor);
      existingThemeMeta.replaceWith(replacement);
    }
  } else {
    const created = doc.createElement('meta');
    created.setAttribute('name', 'theme-color');
    created.setAttribute('content', config.themeColor);
    head.appendChild(created);
  }

  const statusMeta = head.querySelector(
    'meta[name="apple-mobile-web-app-status-bar-style"]'
  );
  if (statusMeta) {
    statusMeta.setAttribute('content', config.statusBarStyle);
  }
}
