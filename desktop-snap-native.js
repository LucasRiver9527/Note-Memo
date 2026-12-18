'use strict';
// Windows main-process adapter; only operates on BrowserWindows owned by this app.
const koffi = require('koffi');
const user32 = koffi.load('user32.dll');
const getWindowRect = user32.func('bool __stdcall GetWindowRect(void *window, void *rect)');
const setWindowPos = user32.func('int __stdcall SetWindowPos(void *window, void *after, int x, int y, int width, int height, uint32_t flags)');
const hwnd = (window) => {
  const buffer = window.getNativeWindowHandle();
  return buffer.length === 8 ? buffer.readBigUInt64LE() : BigInt(buffer.readUInt32LE());
};
function physicalBounds(window) {
  const rect = Buffer.alloc(16);
  if (!getWindowRect(hwnd(window), rect)) throw new Error('GetWindowRect failed');
  const [x,y,right,bottom] = [0,4,8,12].map(i => rect.readInt32LE(i));
  return { x, y, width: right-x, height: bottom-y };
}
// SetWindowPos sends window messages synchronously. Dispatch it off the UI
// thread so Electron cannot re-enter JS on the FFI call's temporary stack.
function position(window, p, width, height, flags) {
  return new Promise((resolve, reject) => {
    setWindowPos.async(hwnd(window), null, p.x, p.y, width, height, flags, (error, ok) => {
      if (error || !ok) reject(error || new Error('SetWindowPos failed'));
      else resolve();
    });
  });
}
function moveToPhysical(window, p) {
  // SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER
  return position(window, p, 0, 0, 0x0215);
}
function logicalBounds(window, screen) {
  const bounds = physicalBounds(window);
  const p = screen.screenToDipPoint({x:bounds.x,y:bounds.y});
  const scale = screen.getDisplayNearestPoint(p).scaleFactor;
  return {...p, width:Math.round(bounds.width/scale), height:Math.round(bounds.height/scale)};
}
function targetPhysicalBounds(window, candidate, display, inset, screen) {
  const current=physicalBounds(window);
  const point=screen.dipToScreenPoint({x:Math.round(candidate.bounds.x),y:Math.round(candidate.bounds.y)});
  const area=screen.dipToScreenRect(window,display.workArea);
  const margin=Math.round(inset*display.scaleFactor);
  if(candidate.xEdge==='left')point.x=area.x+margin;
  if(candidate.xEdge==='right')point.x=area.x+area.width-margin-current.width;
  if(candidate.yEdge==='top')point.y=area.y+margin;
  if(candidate.yEdge==='bottom')point.y=area.y+area.height-margin-current.height;
  return {...point,width:current.width,height:current.height};
}
function placePreview(window, rect) {
  // Preview alone is resized; the user's note always uses SWP_NOSIZE.
  return position(window, rect, rect.width, rect.height, 0x0214);
}
module.exports = () => ({physicalBounds, moveToPhysical, logicalBounds, targetPhysicalBounds, placePreview});
