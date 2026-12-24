import {action,event,input,pin,pure} from './define.js';
const target=pin('target','Widget Owner','object'),instance=input('instance','Instance','string','HUD'),element=pin('element','Element','string'),player=pin('player','Player','int');
export const feature={id:'uinavigation',title:'UI Navigation · UI 포커스 이동',
  ai:'Gamepad and keyboard navigation of game widgets in the native player (editor Play and packaged Windows games). Show UI, then Open Menu: d-pad, left stick or arrow keys move focus by screen position, A / Enter / Space confirms, B / Escape fires On UI Back. Widget properties navUp, navDown, navLeft, navRight name explicit neighbours and focusColor sets the ring color. Set Input Mode "ui" navigates the front widget without Open Menu; "game" turns navigation off.',
  nodes:[
    action('uiOpenMenu','Open Menu','메뉴 열기 (포커스 가두기)','UI|메뉴',[target,instance,element],[],'Makes a shown widget the top menu: focus stays inside it until Close Menu, Remove UI, hiding its root or a newer menu. element is the first focused element; empty = top-left one. Call after Show UI.'),
    action('uiCloseMenu','Close Menu','메뉴 닫기 (포커스 돌려주기)','UI|메뉴',[target,instance],[],'Stops navigation of this widget without removing it; the menu opened before it gets its focus back.'),
    action('uiNavigate','Navigate UI','UI 포커스 조작','UI|메뉴',[input('command','Command (up / down / left / right / confirm / back)','string','confirm'),player],[],'Does what the matching gamepad button does in the active menu. Use it for custom keys, tests and automation.'),
    pure('uiFocusedWidget','Get Focused Widget','포커스된 위젯 가져오기','UI|메뉴',[player],[pin('return','Valid','bool'),pin('owner','Owner','object'),instance,element,pin('type','Type','string'),pin('text','Text','string'),pin('value','Value','float')],'The focused element of the active menu of a local player (0-3). Valid is false when no menu takes input.'),
    event('onUiBack','On UI Back','UI 뒤로 가기','UI|메뉴',[instance,player],'Fires on the widget owner when B or Escape is pressed in its active menu. Close or remove the menu here.'),
    event('onUiFocusChanged','On UI Focus Changed','UI 포커스 바뀜','UI|메뉴',[instance,element,player],'Fires on the widget owner when gamepad, keyboard or Navigate UI moves focus to an element.'),
  ]};
