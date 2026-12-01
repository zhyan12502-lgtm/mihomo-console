type Sheet = { busy: () => boolean; close: () => void };
const sheets: Sheet[] = [];
export function registerSheet(sheet: Sheet) {
  sheets.push(sheet);
  return () => {
    const index = sheets.indexOf(sheet);
    if (index >= 0) sheets.splice(index, 1);
  };
}
export function createBackHandler(actions: {
  home: () => boolean;
  goHome: () => void;
  busy: () => boolean;
  notify: (message: string) => void;
  minimize: () => void;
}) {
  let lastPress = -Infinity;
  return () => {
    const top = sheets[sheets.length - 1];
    if (top) {
      lastPress = -Infinity;
      if (top.busy() || actions.busy()) actions.notify('操作进行中，请稍候');
      else top.close();
    } else if (!actions.home()) {
      lastPress = -Infinity;
      actions.goHome();
    } else {
      const now = performance.now();
      if (now - lastPress <= 2000) {
        lastPress = -Infinity;
        actions.minimize();
      } else {
        lastPress = now;
        actions.notify('再按一次返回键退出');
      }
    }
  };
}
