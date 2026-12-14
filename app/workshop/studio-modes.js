import {translateMode} from './translate-mode.js';
// Both layouts operate on the same live scene and existing project storage.
const markup=`<style>
*{box-sizing:border-box}
.shell{margin:0;color:#18253d;background:#edf1f7;font:14px "Segoe UI",sans-serif;--a:#3555da;--sub:#62718a;--b:#dfe5ed;--s:0 6px 25px #283f6520,0 1px 3px #283f6512;user-select:none}
button,input,select{font:inherit;color:inherit}
button{background:none;border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-weight:550;padding:9px 11px;border-radius:9px;white-space:nowrap}
button:hover{background:#edf1fa}
button:disabled{opacity:.35;cursor:default}
button:focus-visible{outline:2px solid #3353d7}
svg{width:19px;height:19px;flex-shrink:0;stroke:currentColor;fill:none;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
header,.row,.modes,.brand,footer,.white,.rail,.panel,.colors,.xforms,.dims{display:flex;align-items:center}
header,footer{background:white;border-bottom:1px solid var(--b);padding:0 21px;justify-content:space-between}
header{height:68px;position:relative;z-index:3;gap:12px}
.brand{gap:9px;font-weight:700;font-size:19px;letter-spacing:-.7px}
.brand svg{width:33px;height:33px}
.sep{width:1px;height:23px;background:var(--b);margin:0 12px}
.file{font-weight:550;white-space:nowrap}
.row{gap:5px}
.modes{background:#edf0f6;padding:4px;border-radius:12px;position:absolute;left:50%;transform:translateX(-50%)}
.modes button{min-width:106px;font-size:14px;color:#52617a}
.modes .active{color:var(--a);box-shadow:0 1px 5px #13214a26;background:white}
.badge{color:#66728b;font-size:11px;letter-spacing:.7px;padding:4px 8px;border:1px solid var(--b);border-radius:7px;margin-left:10px;font-weight:650}
.primary{background:var(--a);color:white;padding:11px 16px}
.primary:hover{background:#2744bf}
main{display:flex;height:calc(100dvh - 102px);min-height:450px}
#viewport{min-width:0;flex:1;position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,#fafbff 0,#eaf0f8 70%,#e0e7f1)}
canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
canvas:active{cursor:grabbing}
.white,.rail,.panel{background:#fffffffa;box-shadow:var(--s);border-radius:15px;border:1px solid #dfe5ec}
.rail{flex-direction:column;gap:4px;padding:7px;position:absolute;left:20px;top:50%;transform:translateY(-50%)}
.rail button{width:80px;height:74px;flex-direction:column;font-size:12px;gap:4px}
.rail svg,#parts .shape svg{width:35px;height:35px}
.rail .caption{padding:9px 0 4px;color:var(--sub);font-weight:600;font-size:12px}
.white{position:absolute;padding:4px}
.zoom{right:18px;bottom:20px;flex-direction:column}
.zoom button{padding:9px}
.zoom span{font-size:11px;color:var(--sub);padding:3px}
.white .sep{margin:0 4px}
.views{left:20px;top:19px;border-radius:12px}
.views button{font-size:13px;font-weight:500}
.views .active,.chosen{background:#e8edff!important;color:#264bcc}
.panel{position:absolute;gap:17px;bottom:20px;left:50%;transform:translateX(-50%);padding:12px 16px}
.colors{gap:9px}
.swatch{border-radius:50%;width:24px;height:24px;padding:0;box-shadow:inset 0 0 0 1px #17213314;background:var(--col)!important}
.swatch[data-on=true]{outline:2px solid var(--a);outline-offset:3px}
.swatch:hover{transform:scale(1.09)}
.name{font-weight:650;font-size:14px;white-space:nowrap}
small{display:block;color:var(--sub);font-size:12px;margin-top:3px;font-weight:400}
.panel .sep{margin:0;height:32px}
.panel button svg{width:18px}
.panel button{font-size:13px}
footer{height:34px;border-top:1px solid var(--b);border-bottom:0;font-size:12px;color:#62718a;gap:10px}
footer .row{gap:9px}
footer svg{width:16px;height:16px}
.dot{background:#18a27c;width:7px;height:7px;border-radius:50%}
aside{width:245px;background:#fff;flex:none;overflow-y:auto;border-right:1px solid var(--b)}
aside.right{width:281px;border-left:1px solid var(--b);border-right:none}
section{padding:17px 16px;border-bottom:1px solid var(--b)}
h3{margin:0 0 13px;font-weight:650;font-size:14px}
h3 span{color:var(--sub);font-weight:450;margin-left:6px}
#parts{display:grid;grid-template-columns:repeat(2,1fr);gap:7px}
#parts button{flex-direction:column;background:#f6f8fc;gap:4px;font-size:12px;font-weight:500}
#parts button:hover{background:#e9edfc}
#items button{width:100%;justify-content:flex-start;font-weight:500;font-size:13px;padding:10px;overflow:hidden}
#items button svg{width:17px;height:17px}
.right label{display:block;color:var(--sub);font-size:12px;margin:15px 0 7px}
.right input,.right select{border:1px solid #dbe1ec;border-radius:8px;min-width:0;width:100%;padding:8px;background:#fafbfe;font-size:13px}
.dims{gap:5px}
.dims div{flex:1;position:relative;min-width:0}
.dims b{position:absolute;left:7px;top:9px;font-size:11px}
.dims input{padding:7px 4px 7px 21px;appearance:textfield}
.dims input::-webkit-inner-spin-button{appearance:none}
.dims div:first-child b{color:#db5060}
.dims div:nth-child(2) b{color:#15936b}
.dims div:nth-child(3) b{color:#3f60db}
.right .colors{margin:14px 0 6px;justify-content:space-between;padding:0 4px}
.right .row button{background:#f1f4fb;font-size:13px;flex:auto}
.right .row button:hover{background:#e6ecfc}
.right .row{margin-top:13px}
#sideDelete,#remove{color:#b44545}
.shell.simple .pro,.shell.full .simpleOnly{display:none!important}
.axis{position:absolute;right:17px;top:17px;width:78px;height:78px;pointer-events:none}
.axis svg{width:100%;height:100%}
.axis text{font:bold 12px 'Segoe UI';stroke:none}
.axis circle{stroke:none}
.axis path{stroke-width:2.5}
.caption-float{position:absolute;left:21px;bottom:24px;line-height:1.6;color:var(--sub);font-size:12px}
#notice{position:absolute;left:50%;transform:translateX(-50%);bottom:105px;background:#1b2c47;color:white;border-radius:10px;padding:11px 17px;font-size:13px;pointer-events:none;text-align:center;z-index:2}
#notice:empty{display:none}
.tiny{font-size:12px;color:var(--sub)}
.dots{flex:1;border-bottom:1px dotted #bdc9db;margin:0 6px}
.meta{display:flex;align-items:center;margin-top:10px;font-size:12px}
.meta span{color:var(--sub)}
#help{width:380px;color:inherit;border:0;border-radius:17px;padding:24px;box-shadow:0 16px 70px #11234538}
#help::backdrop{background:#13284355}
#help p{line-height:1.6}
#help h2{margin:0 0 8px}
#help button{float:right}
.onlywide{display:inline}

@media(max-width:1180px){aside{width:201px}
aside.right{width:252px}
.onlywide,.badge{display:none}
.rail{left:14px}
.rail button{height:63px}
.panel{gap:13px}
.views{top:12px;left:12px}
.views button{padding:8px}
.right .row button{padding:9px 7px}
}

@media(max-width:960px){.file,.brand+.sep,.helpText{display:none}
header{padding:0 12px}
.panel{gap:10px;padding:10px}
.panel button{padding:9px 7px}
.full .axis{display:none}
.panel .name{display:none}
.panel .sep:first-of-type{display:none}
aside{width:170px}
aside.right{width:221px}
section{padding:14px 10px}
.colors{gap:6px}
.swatch{width:21px;height:21px}
.right .row button{font-size:12px}
.full .views button{font-size:12px;padding:7px}
.modes button{min-width:86px}
.full #percent{font-size:10px}
.full #parts{grid-template-columns:1fr 1fr}
.full #parts button{padding:8px 4px}
}

@media(max-height:710px){.rail button{height:56px;gap:3px}
.rail .caption{display:none}
.rail button svg{width:30px;height:30px}
.panel{bottom:12px;padding:9px 12px}
.zoom{bottom:12px;right:12px}
header{height:58px}
main{height:calc(100dvh - 92px)}
.right section{padding-block:11px}
.right label{margin-top:10px}
}

@media(max-width:760px){.brand span,header .sep,.primary span,.hint,.panel .sep,.panel .onlywide{display:none}
.modes{left:41%}
.modes button{font-size:12px;min-width:63px;padding:9px 6px}
.modes svg{display:none}
header .row{gap:0}
header button{padding:9px 6px}
.primary{padding:9px}
.panel{padding:8px;gap:5px;max-width:98%}
.panel button{font-size:0;gap:0;padding:7px}
.rail{left:7px;padding:4px}
.rail button{font-size:10px;width:54px}
.rail svg{width:27px}
.zoom{right:6px;bottom:84px}
.axis{display:none}
main{flex-wrap:wrap}
.shell.full main{display:grid;grid-template-columns:40% 60%;grid-template-rows:56% 44%}
.shell.full #viewport{grid-area:1/1/2/3}
aside,aside.right{width:auto}
.full .zoom{bottom:6px}
.full .caption-float{display:none}
footer{padding:0 10px;font-size:10px}
.full .views{top:5px}
.full section{padding:10px}
.full #parts button{font-size:10px}
#helpBtn{display:none}
.views button{font-size:11px;padding:7px}
.views{left:7px;top:6px}
}


.name{max-width:155px;overflow:hidden;text-overflow:ellipsis}

.shell.warn .dot{background:#e7841c}
.shell.warn #status{color:#c75410;font-weight:600}

.dark{color:#eff4ff;--sub:#b5c3d9;--b:#35445d;--a:#4b6ce9;--s:0 6px 24px #040b1e44}

.dark #viewport{background:radial-gradient(ellipse at 50% 45%,#344b68,#19283d 80%)}

.dark header,.dark aside,.dark footer,.dark .rail,.dark .white,.dark .panel,.dark #help{background:#202f46;border-color:var(--b)}

.dark button:hover,.dark .modes,.dark .right .row button,.dark .right input,.dark #parts button,.dark #reset{background:#2d3e58!important;border-color:#485b78}

.dark button:hover{color:#a7cbff}
.dark footer,.dark .badge,.dark .modes button{color:#b4c7e3}

.dark .chosen,.dark .active,.dark #parts button:hover{color:#d8e6ff!important;background:#355281!important}

.dark .swatch:hover{background:var(--col)!important}
.dark #sideDelete,.dark #remove{color:#ff9797}
.dark.warn #status{color:#ffad6e}

.dark .dims b{filter:brightness(1.45)}

@media(max-width:1020px){header .row{gap:0}
header button{padding-inline:7px}
.badge{display:none}
}

@media(max-width:760px){header button{padding-inline:5px}
.modes{left:36%}
.panel .name{display:none}
.simple .rail{top:48%}
}

@media(max-width:360px){#theme{display:none}
}


:host{position:fixed;inset:0;pointer-events:none;z-index:12;display:block}
:host([hidden]),[hidden]{display:none!important}
.shell,.shell.dark #viewport,.shell #viewport{background:transparent}
header,footer,aside,.white,.rail,.panel,#actions,#notice{pointer-events:auto}
#actions{position:absolute;top:60px;left:18px;width:250px;z-index:5;border-radius:12px;padding:7px;box-shadow:var(--s);background:white;border:1px solid var(--b);overflow:auto;max-height:calc(100vh - 70px)}
#actions button{display:flex;justify-content:flex-start;width:100%}
#actions select{width:calc(100% - 14px);border:1px solid var(--b);border-radius:8px;margin:6px 7px;padding:7px;background:white}
.dark #actions,.dark #actions select{background:#202f46}
.brand{padding:4px}
#projectTitle{max-width:clamp(115px,16vw,330px);overflow:hidden;text-overflow:ellipsis}
#items button{white-space:normal;overflow-wrap:anywhere;text-align:left}
#sideDelete,#modeRemove{color:#bd4d4d}
.dark #modeRemove{color:#ff9797}
footer button{padding:5px 8px;max-width:250px;overflow:hidden;text-overflow:ellipsis}
.panel{max-width:calc(100vw - 130px)}
#selected{white-space:nowrap;display:block;overflow:hidden;text-overflow:ellipsis;max-width:130px}
.file{display:flex}
#actions button,.modes button{min-height:34px}
@media(max-width:1250px){header{padding:0 10px}header button{padding:8px}#projectTitle{max-width:112px}#workshop{display:none}}
@media(max-width:1010px){.brand span,.brand+.sep{display:none}header .row{gap:0}header button{padding:7px}#make{display:none}#projectTitle{max-width:85px}.panel .name{display:none}}
@media(max-width:840px){#save span,#projectTitle{display:none}#fileMenu{display:flex;padding-inline:12px}.modes{left:43%}.hint{display:none}}
@media(max-width:700px){.panel{max-width:99%}#theme{display:none}.modes{left:46%}.brand{padding:0}#actions{top:54px}.rail .caption{display:none}}
@media(max-height:630px){.rail button{height:46px}.rail button svg{height:22px}.rail{gap:0;top:49%}.panel{bottom:4px}}
</style><div class="shell simple">
<header>
<div class="row">
<button class="brand" id="backHome" title="Проекты">
<svg viewBox="0 0 34 36" stroke="none" style="stroke:none">
<path d="M17 1 32 9 17 17 2 9Z" fill="#7197ff"/>
<path d="M2 11 16 19 16 35 2 27Z" fill="#3556da"/>
<path d="M18 19 32 11 32 27 18 35Z" fill="#192d88"/>
</svg>
<span>3D Studio</span>
</button>
<i class="sep">
</i>
<button class="file" id="fileMenu" aria-expanded="false">
<span id="projectTitle">
</span> ▾</button>
</div>
<div class="modes">
<button class="active" id="simple" data-i="leaf">Простой</button>
<button id="full" data-i="tune">Полный</button>
</div>
<div class="row">
<button id="modeUndo" data-i="undo" title="Отменить действие (Ctrl+Z)">
</button>
<button id="redo" data-i="redo" title="Повторить действие (Ctrl+Y)">
</button>
<button id="theme" data-i="moon" title="Светлая или тёмная тема">
</button>
<button id="make" title="Создать по описанию">
<svg viewBox="0 0 24 24">
<path d="M10 3Q10 12 2 12Q10 12 10 21Q10 12 19 12Q10 12 10 3ZM19 2V8M16 5H22"/>
</svg>
</button>
<button id="workshop">Мастерская</button>
<button id="save" class="primary" data-i="download" title="Экспорт 3D">
<span>Экспорт</span>
</button>
</div>
</header>
<main>
<aside class="pro">
<section>
<h3>Добавить фигуру</h3>
<div id="parts">
</div>
</section>
<section>
<h3>Объекты <span id="total">
</span>
</h3>
<div id="items">
</div>
</section>
</aside>
<div id="viewport">
<div class="white views">
<button id="home" class="active" data-i="cube">3D</button>
<button id="front">Спереди</button>
<button id="top">Сверху</button>
<i class="sep">
</i>
<button data-i="grid" class="active" id="grid" title="Показать или скрыть сетку">
</button>
</div>
<div class="rail simpleOnly" id="rail">
<span class="caption">Добавить</span>
</div>
<div class="white zoom">
<button id="plus" data-i="plus" title="Приблизить">
</button>
<span id="percent">
</span>
<button id="minus" data-i="minus" title="Отдалить">
</button>
<button id="fit" data-i="fit" title="Показать всё">
</button>
</div>
<div class="caption-float pro">
</div>
<div id="notice" role="status"></div>
<div class="panel simpleOnly">
<div class="name">
<span id="selected">
</span>
<small>Параметры детали</small>
</div>
<i class="sep">
</i>
<div class="colors">
</div>
<i class="sep">
</i>
<div class="row">
<button id="rotate" data-i="rotate" title="Повернуть деталь на 90°">Повернуть</button>
<button id="modeCopy" data-i="copy" title="Создать копию">Копия</button>
<button id="modeRemove" data-i="trash" title="Удалить деталь">
</button>
</div>
</div>
</div>
<aside class="right pro">
<section>
<h3>Свойства детали</h3>
<input id="objName" maxlength="80" aria-label="Название детали">
<label>Цвет</label>
<div class="colors">
</div>
</section>
<section>
<h3>Трансформация</h3>
<div id="fields">
</div>
<div class="row">
<button id="sideCopy" data-i="copy">Копия</button>
<button id="sideDelete" data-i="trash">Удалить</button>
</div>
</section>
<section>
<h3>Рабочая область</h3>
<div class="meta">
<span>Объектов</span>
<i class="dots">
</i>
<b id="num">
</b>
</div>
<div class="meta">
<span>Стол, мм</span>
<i class="dots">
</i>
<b id="overall">
</b>
</div>
<button id="reset" style="margin-top:12px;width:100%;background:#eef2fa">Все инструменты</button>
</section>
</aside>
</main>
<footer>
<span class="row">
<i class="dot">
</i>
<span id="status">Модель готова</span>
</span>
<span class="row hint">
<span data-i="mouse">
</span>Тяните мышью для обзора · Колесо для масштаба · Щелчок для выбора</span>
<span class="row">
<button id="saveFile">Сохранить</button>
</span>
</footer>
<div id="actions" hidden>
<button id="listProjects">Проекты</button>
<button id="manual">Сохранить проект</button>
<button id="backup">Скачать файл проекта</button>
<button id="png">Снимок PNG</button>
<button id="generator">Создать по описанию</button>
<button id="tools">Мастерская</button>
<button id="classic">Классический вид</button>
<button id="fullscreen">Полный экран</button>
<select id="locale" aria-label="Language">
<option value="ru">Русский</option>
<option value="en">English</option>
<option value="zh">中文</option>
</select>
</div></div>`;
export function installModes(bridge,context){
 const native=id=>document.getElementById(id);
 const host=document.createElement('div');host.id='editorModes';host.hidden=true;
 const shadow=host.attachShadow({mode:'open'});shadow.innerHTML=markup;
 const $=id=>shadow.getElementById(id),shell=shadow.querySelector('.shell');
 document.body.append(host);
const paths={moon:'M20 15.4A9.1 9.1 0 0 1 8.6 4 9 9 0 1 0 20 15.4Z',leaf:'M20 3C10 3 2 6 5 17C15 22 21 15 20 3ZM3 21L15 9',tune:'M4 5H20M4 12H20M4 19H20M9 2V8M16 9V15M8 16V22',undo:'M9 4L3 10L9 16M3 10H15A6 6 0 0 1 21 16V19',redo:'M15 4L21 10L15 16M21 10H9A6 6 0 0 0 3 16V19',info:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 11V17M12 7V7.5',download:'M12 3V15M7 10L12 15L17 10M4 15V20H20V15',grid:'M3 3H21V21H3ZM3 9H21M3 15H21M9 3V21M15 3V21',cube:'M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22',fit:'M9 4H4V9M15 4H20V9M4 15V20H9M15 20H20V15',plus:'M4 12H20M12 4V20',minus:'M4 12H20',copy:'M9 9H21V21H9ZM15 6V3H3V15H6',rotate:'M3 11A9 9 0 1 1 6 19M3 4V11H10',trash:'M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17',mouse:'M5 10A7 7 0 0 1 19 10V15A7 7 0 0 1 5 15ZM12 6V10'};
const icon=i=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[i]+'"/></svg>';
shadow.querySelectorAll('[data-i]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.i)));
const palette=['#f67b3a','#f7bc47','#30a393','#4672de','#8b68d3','#faf0d7','#28354a'];
const names=['Мандарин','Мёд','Нефрит','Синий','Сирень','Слоновая кость','Графит'];
const shapes={
 cube:['Куб','<path fill="#92afff" d="M3 7L12 2L21 7L12 12Z"/><path fill="#5981e8" d="M3 7L12 12V22L3 17Z"/><path fill="#3059bd" d="M21 7L12 12V22L21 17Z"/>'],
 ball:['Шар','<circle cx="12" cy="12" r="10" fill="#9469d3"/><circle cx="10.7" cy="10" r="8" fill="#af86e9"/><circle cx="9" cy="8" r="4" fill="#caa4fb"/>'],
 tube:['Цилиндр','<path fill="#21a78e" d="M4 6V18A8 4 0 0 0 20 18V6Z"/><path fill="#187e75" d="M15 6V21.8Q20 21 20 18V6Z"/><ellipse fill="#74dcca" cx="12" cy="6" rx="8" ry="4"/>'],
 cone:['Конус','<path fill="#f3a448" d="M12 2L2 17A10 5 0 0 0 22 17Z"/><path fill="#d87a2f" d="M12 2L15 21.8Q21 21 22 17Z"/>'],
 ring:['Кольцо','<ellipse cx="12" cy="13" rx="8.5" ry="5.6" fill="none" stroke="#be4870" stroke-width="6"/><ellipse cx="12" cy="11.5" rx="8.5" ry="5.6" fill="none" stroke="#f3799e" stroke-width="5"/>'],
 roof:['Пирамида','<path fill="#41b9e8" d="M12 2L1 15L12 22L23 15Z"/><path fill="#1e87bc" d="M12 2V22L23 15Z"/>']};
 const types={cube:'cube',ball:'sphere',tube:'cylinder',cone:'cone',ring:'torus',roof:'pyramid'};
 const language=native('uiLanguage');
 const tr=s=>translateMode(s,language.value);
 const fire=id=>native(id)?.click();
 const on=(id,fn)=>$(id).onclick=fn;
 const home=native('projectHome'), tour=native('beginnerTour'), chooser=native('export3dChooser');
 const oldExport=native('export'), actions=$('actions');
 let mode=['full','simple'].includes(localStorage.getItem('3dstudio.mode'))?localStorage.getItem('3dstudio.mode'):'simple';
 let classic=false, previousId, timeout;
 const style=document.createElement('style');
 style.textContent=`
 body.studio-modern{overflow:hidden!important}
 body.studio-modern>header,body.studio-modern>main>aside,body.studio-modern #studioFullscreenBtn,
 body.studio-modern #layoutRestoreFloating,body.studio-modern #specialToolsToggle,body.studio-modern #settingsDock,
 body.studio-modern #specialToolsPanel,body.studio-modern #featureExperiment{display:none!important}
 body.studio-modern>main{display:block!important;position:fixed!important;inset:0!important;height:100dvh!important;width:100vw!important;padding:0!important}
 body.studio-modern>main>#view{position:fixed!important;left:var(--mode-x)!important;top:var(--mode-y)!important;width:var(--mode-w)!important;height:var(--mode-h)!important;max-height:none!important;margin:0!important;min-height:0!important}
 body.studio-modern #contextMenu{z-index:1500!important}
 #newLayout{position:fixed;bottom:14px;left:14px;z-index:5100;background:#3555da!important;color:white!important;border-radius:10px;padding:10px 15px}
 #newLayout[hidden]{display:none!important}
 `;
 document.head.append(style);
 const modern=document.createElement('button');modern.id='newLayout';modern.hidden=true;
 document.body.append(modern);
 modern.onclick=()=>{classic=false;activate()};
 function closeMenu(){actions.hidden=true;$('fileMenu').setAttribute('aria-expanded','false')}
 function layout(){
  if(host.hidden)return;
  const r=$('viewport').getBoundingClientRect();
  for(const [key,value] of Object.entries({x:r.x,y:r.y,w:r.width,h:r.height})){
   document.body.style.setProperty('--mode-'+key,value+'px');
  }
  context.resize();
 }
 function activate(){
  const show=home.hidden&&(!tour||tour.hidden);
  const visible=show&&!classic;
  modern.hidden=!show||!classic;
  document.body.classList.toggle('studio-modern',visible);
  host.hidden=!visible;
  closeMenu();chooser.hidden=true;
  if(visible){
   if(chooser.parentElement!==document.body)document.body.append(chooser);
   setMode(mode);sync(bridge.state());
  }else if(chooser.previousElementSibling!==oldExport)oldExport.after(chooser);
  if(!home.hidden)previousId=null;
  requestAnimationFrame(()=>{if(visible)layout();else window.dispatchEvent(new Event('resize'))});
 }
 function setMode(value){
  mode=value;
  shell.classList.toggle('full',mode==='full');
  shell.classList.toggle('simple',mode==='simple');
  for(const key of ['simple','full']){
   $(key).classList.toggle('active',key===mode);$(key).setAttribute('aria-pressed',String(key===mode));
  }
  layout();
 }
 const visibility=new MutationObserver(activate);
 for(const target of [home,tour])if(target)visibility.observe(target,{attributes:true,attributeFilter:['hidden']});
 new ResizeObserver(()=>requestAnimationFrame(layout)).observe($('viewport'));
 for(const key of ['simple','full'])on(key,()=>{
  setMode(key);try{localStorage.setItem('3dstudio.mode',key)}catch{}
 });
 on('fileMenu',()=>{actions.hidden=!actions.hidden;$('fileMenu').setAttribute('aria-expanded',String(!actions.hidden))});
 document.addEventListener('pointerdown',e=>{if(!e.composedPath().includes(actions)&&!e.composedPath().includes($('fileMenu')))closeMenu()},true);
 actions.addEventListener('click',e=>{if(e.target.closest('button'))closeMenu()});
 shadow.addEventListener('keydown',e=>{
  if(e.key==='Escape')closeMenu();
  if(e.key==='Enter'&&e.target.matches('input'))e.target.blur();
  if(e.target.matches('input,select,textarea'))e.stopPropagation();
 });
 document.addEventListener('keydown',e=>{
  if(host.hidden||!(e.ctrlKey||e.metaKey)||e.composedPath()[0]?.matches?.('input,textarea,select')||e.target.isContentEditable)return;
  if(e.code==='KeyY'||e.shiftKey&&e.code==='KeyZ'){e.preventDefault();e.stopImmediatePropagation();bridge.redo()}
 },true);
 for(const [id,target] of Object.entries({backHome:'homeProject',listProjects:'homeProject',manual:'saveProject',saveFile:'saveProject',backup:'downloadProject',make:'generateObjectOpen',generator:'generateObjectOpen',tools:'workshop-open',workshop:'workshop-open',save:'export',fullscreen:'studioFullscreenBtn',modeCopy:'duplicate',sideCopy:'duplicate',modeRemove:'remove',sideDelete:'remove'}))on(id,()=>fire(target));
 for(const k of ['reset','classic'])on(k,()=>{classic=true;activate()});
 on('modeUndo',()=>bridge.undo());on('redo',()=>bridge.redo());on('grid',()=>bridge.grid());
 on('theme',()=>bridge.theme(bridge.state().theme==='light'?'dark':'light'));
 on('png',()=>bridge.png().catch(()=>message(tr('Не удалось создать снимок'))));
 on('rotate',()=>{const obj=bridge.state().selected;if(obj)bridge.set({rotation:{y:obj.rotation.y+90}})});
 for(const [id,action] of Object.entries({home:'home',top:'top',front:'front',fit:'fit',plus:'in',minus:'out'}))on(id,()=>{
  bridge.camera(action);
  if(['home','top','front','fit'].includes(action))for(const b of ['home','top','front'])$(b).classList.toggle('active',b===(action==='fit'?'home':action));
 });
 context.controls.addEventListener('change',()=>{$('percent').textContent=Math.round(100*Math.hypot(220,130,260)/context.controls.getDistance())+'%'});
 $('percent').textContent='100%';
 function message(text){$('notice').textContent=text;clearTimeout(timeout);timeout=setTimeout(()=>$('notice').textContent='',2500)}
 for(const [id,[title,svg]] of Object.entries(shapes))for(const parent of ['parts','rail']){
  const b=document.createElement('button');b.innerHTML='<svg style="stroke:none" viewBox="0 0 24 24">'+svg+'</svg>'+title;
  b.className='shape';b.dataset.shape=types[id];b.onclick=()=>bridge.add(types[id]);b.title=title;$(parent).append(b);
 }
 shadow.querySelectorAll('.colors').forEach(row=>palette.forEach((v,i)=>{
  const b=document.createElement('button');b.className='swatch';b.style.setProperty('--col',v);b.dataset.c=v;b.title=names[i];b.ariaLabel=names[i];b.onclick=()=>bridge.set({color:v});row.append(b);
 }));
 const fields=[];
 for(const [key,title] of Object.entries({position:'Положение, мм',size:'Габариты, мм',rotation:'Поворот, °'})){
  const label=document.createElement('label');label.textContent=title;
  const row=document.createElement('div');row.className='dims';$('fields').append(label,row);
  for(const axis of 'xyz'){
   const cell=document.createElement('div');cell.innerHTML='<b>'+axis.toUpperCase()+'</b><input type="number" step="any">';
   const input=cell.lastChild;input.dataset.field=key+'-'+axis;input.setAttribute('aria-label',title+' '+axis.toUpperCase());
   row.append(cell);
   input.onchange=()=>{
    if(!bridge.set({[key]:{[axis]:input.valueAsNumber}})){
     if(key==='size'&&!(input.valueAsNumber>0))message(tr('Используйте положительный размер'));
     sync(bridge.state());
    }
   };
   fields.push({key,axis,input});
  }
 }
 $('objName').onchange=e=>{const name=e.target.value.trim();if(name)bridge.set({name});else sync(bridge.state())};
 const labels=[],attrs=[];
 const walker=document.createTreeWalker(shadow,NodeFilter.SHOW_TEXT);
 while(walker.nextNode()){
  const node=walker.currentNode;
  if(node.parentElement?.matches('style,script,#status,#projectTitle,#selected,#percent,.caption-float'))continue;
  if(/[а-яё]/i.test(node.data))labels.push([node,node.data.trim()]);
 }
 for(const node of shadow.querySelectorAll('[title],[aria-label]'))for(const attr of ['title','aria-label']){
  if(node.hasAttribute(attr))attrs.push([node,attr,node.getAttribute(attr)]);
 }
 function localize(){
  for(const [node,text] of labels)node.textContent=tr(text);
  for(const [node,key,text] of attrs)node.setAttribute(key,tr(text));
  modern.textContent='◈ '+tr('Новый вид');
  $('locale').value=language.value;
  sync(bridge.state());
 }
 $('locale').onchange=()=>{language.value=$('locale').value;language.dispatchEvent(new Event('change',{bubbles:true}));closeMenu()};
 language.addEventListener('change',()=>queueMicrotask(localize));
 const fmt=v=>Math.round(v*100)/100;
 function sync(state){
  const obj=state.selected;
  if(previousId!==state.projectId||!host.hidden&&$('projectTitle').textContent===''){
   previousId=state.projectId;$('projectTitle').textContent=context.title()||tr('Проекты');
  }
  $('saveFile').title=native('saveStatus')?.textContent||'';
  $('modeUndo').disabled=!state.canUndo;$('redo').disabled=!state.canRedo;
  shell.classList.toggle('dark',state.theme!=='light');
  $('theme').classList.toggle('active',state.theme!=='light');$('grid').classList.toggle('active',state.grid);
  $('selected').textContent=obj?.name||tr('Выберите деталь');
  $('objName').value=obj?.name||'';
  const unit=language.value==='ru'?' мм':language.value==='zh'?' 毫米':' mm';
  $('status').textContent=obj?['x','y','z'].map(k=>fmt(obj.size[k])).join(' × ')+unit:tr('Выберите деталь');
  $('num').textContent=$('total').textContent=state.objects.length;
  const printer=context.printer();$('overall').textContent=[printer.width,printer.depth,printer.height].join(' × ');
  shadow.querySelector('.caption-float').textContent=native('printerModel').selectedOptions[0]?.textContent||'';
  for(const id of ['objName','sideDelete','sideCopy','modeCopy','modeRemove','rotate'])$(id).disabled=!obj;
  for(const b of shadow.querySelectorAll('.swatch')){b.disabled=!obj;b.dataset.on=String(b.dataset.c===obj?.color)}
  for(const {input,key,axis} of fields){input.disabled=!obj;input.value=obj?fmt(obj[key][axis]):''}
  const items=$('items');
  if(items.children.length!==state.objects.length||state.objects.some((o,i)=>items.children[i]?.dataset.uuid!==o.id||items.children[i].textContent!==o.name)){
   items.replaceChildren();
   for(const o of state.objects){
    const button=document.createElement('button');button.innerHTML=icon('cube');button.dataset.uuid=o.id;button.append(document.createTextNode(o.name));button.onclick=()=>bridge.select(o.id);items.append(button);
   }
  }
  for(const button of items.children)button.classList.toggle('chosen',button.dataset.uuid===obj?.id);
 }
 bridge.subscribe(sync);localize();activate();
}
