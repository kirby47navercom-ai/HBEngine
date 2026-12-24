// What an AI client should know before building a game here. Sent as the MCP prompt and resource; `instructions` is the short form.
export const instructions=`HBEngine is a 2D/2.5D/3D game engine; these tools edit the open project and test it without a window.
Work in this order: hbengine_status -> hbengine_find (nodes, components, object kinds) -> hbengine_scene_write, hbengine_blueprint_write, hbengine_widget_write and hbengine_sound_write (many changes in one call) -> hbengine_play (read logs, errors and final state) -> hbengine_screenshot -> hbengine_validate -> hbengine_save.
Never guess node keys, pin names or component properties: look them up with hbengine_find. Edits are undoable (hbengine_history) and stay unsaved until hbengine_save; hbengine_play already includes unsaved edits.
Units: metres, seconds, degrees. Y is up, an actor's forward is +Z. Paths are project relative, for example Assets/Scenes/Level1.hbscene.json. Read the resource hbengine://guide for recipes.`;
export const guide=`# Building a game in HBEngine through MCP

## Order of work
1. hbengine_status: project, startup scene, unsaved documents.
2. hbengine_find: exact node keys with pins, component properties with ranges, object kinds, asset kinds.
3. hbengine_scene_write: add, modify and remove objects in one undoable edit. Give new objects a readable id ("Goal") so blueprints can refer to it.
4. hbengine_blueprint_write: variables, nodes and connections in one undoable edit. Attach it with hbengine_scene_write modify {object, blueprint}.
5. hbengine_widget_write for screens, hbengine_sound_write for sounds, hbengine_effect for particle effects (fire, smoke, explosions, weather), hbengine_physics for ragdolls, breakable objects and soft bodies, hbengine_rig to rig a skinned model and author its animations from poses, hbengine_patch {path, create:true, text} for drawings (.svg in Assets/Textures) and other text files.
6. hbengine_play: play it with steps or scripted keys, read logs, error.node, screens, sounds and the final state of watched objects. Fix, repeat.
7. hbengine_screenshot, hbengine_validate, hbengine_save.
8. hbengine_build: action check, then build, makes the finished game (Windows, web, Android, iOS, Linux, macOS, Linux server).

## World
- Metres, seconds, degrees. Right-handed axes, Y up. An actor's forward is +Z, so rotation [0,90,0] faces +X. Cameras look along their own -Z.
- Sizes at scale 1: cube 1 m, sphere 1.2 m across, cylinder 0.9 across and 1.2 high, cone 1.2 across and 1.2 high, capsule 0.7 across and 1.5 high, all centred on their position. A "character" stands with its feet at its position.
- Shapes and sprites are solid. Pass solid:false for scenery, for parts of a character and for everything else the player should pass through.
- A sprite drawn with drawMode "tiled" repeats its texture over width x height; pixelsPerUnit sets how big one tile is. toneMapping "display" keeps the colours of a drawing exact.
- 2D games use the XY plane, the 2D components (SpriteRenderer, Rigidbody2D, BoxCollider2D …) and an orthographic Camera.
- position, rotation and scale of a child are relative to its parent.
- Folders: Assets/Scenes, Assets/Blueprints, Assets/Materials, Source (C++). The game starts in the project's startup scene.

## Blueprints
- A graph starts at an event node (beginPlay, tick, input, beginOverlap …). Exec pins (exec, then, true, false …) decide order; one exec output goes to one node, use sequence to split.
- Object pins take "self", an object id, or a connection. A blueprint attached to an object runs once per object, and "self" is that object.
- Connections are written "tick.then -> move.exec". "tick -> move" is the same for exec pins. One field of a vector pin is "pos.return.x".
- Talk to another object: declare interfaces:[{name:"AddScore",inputs:["points:int"]}] and use interfaceCall {function:"AddScore",target:"Game"}; it runs the function AddScore of the blueprint on Game.
- A blueprint_write call may hold whole functions: functions:[{name,inputs,outputs,nodes,connections}] with "entry" and "return" as the ends. "a -> b -> c" chains exec pins.
- int/float/bool to string and int to float are converted automatically.
- A function can have local variables (hbengine_blueprint_write view + locals). Every call starts from their defaults, recursive calls included.
- Multiply speeds by the tick delta so movement does not depend on the frame rate.

## Recipes
Move while a key is held (blueprint on the moving object):
  nodes: tick; right {key:"inputKeyDown",inputs:{key:"D"}}; if {key:"branch"}; step {key:"multiply",inputs:{b:4}}; offset {key:"vec3"}; move {key:"translate",inputs:{target:"self"}}
  connections: tick -> if; right.return -> if.condition; if.true -> move.exec; tick.delta -> step.a; step.return -> offset.x; offset.return -> move.value
Walkable player: add kind "character" and set components {"CharacterMovement":{"autoPossess":true}}; keyboard movement and jump then work without a blueprint.
Trigger area: add kind "trigger"; its blueprint uses beginOverlap; the other object needs a collider and a Rigidbody.
Player check in an overlap: tags:["Player"] on the player, tagHas with beginOverlap.other -> target.
Moving platform: an empty with Spline points; the platform gets Rigidbody (or Rigidbody2D) {bodyType:"kinematic"} and SplineMovement {spline, speed, mode:"pingpong"}. Characters standing on it are carried.
Jump pad: launchCharacter on overlap. Low passage: crouch/unCrouch and CharacterMovement crouchHeight.
Menus: widget_write a screen whose button has on:{click:"StartGame"}; in the blueprint that shows it: uiShow {target:"self"} -> uiOpenMenu {element} -> gamePaused; customEvent StartGame -> uiRemove -> gamePaused false. uiOpenMenu makes arrows, Enter and the gamepad work.
Game over and again: customEvent Retry -> gameStateWrite {"retry":true} -> gamePaused false -> reloadScene; at beginPlay gameStateRead + contains tells whether to skip the start menu.
Best score: statGet, max, statSet.
Do something once: put doOnce between the event and the action.
Camera that follows: Camera component followTarget (object id) and followOffset. Only the view moves, not the camera object: hang a 2D backdrop on the followed object.
Show text: find "widget" nodes, or the TextRender component for text in the world.
Print state to check a game: print; its messages come back in hbengine_play logs.

## Testing
- hbengine_play {seconds:2, inputs:[{key:"D",at:0,until:1.5}], watch:["Player"]} returns ok, logs, error and objects. Time steps are fixed at 1/60 s, so runs repeat exactly.
- steps:[{press:"Enter"},{walk:"Coin_1"},{near:["Lift","Player"],within:2},{walk:"Lift"},{walk:[8,0,0],keys:["Space"]}] plays without guessing times: each step waits for the one before. A step that cannot finish says where the player got stuck.
- ui lists the open screens with their texts and the focused button, sounds what was heard, saved what was stored; pass saved back in to start with it.
- Play the game to its win and to its failure, then look at a picture of both (screenshot:true).
- error.node, error.blueprint and error.object say which node failed for which object.
- trace:{blueprint,object} lists the nodes that ran with their values: use it when a graph does nothing or takes the wrong branch. breakpoints:[{blueprint,node,step:"over",count:5}] shows variables at one node and the nodes after it.
- sampleEvery records positions during the run (jump arcs, patrols).
- Keep behaviour checked: hbengine_create_asset {kind:"gametest"} makes a test asset. Set its blueprint (a test-only blueprint using assertTrue, assertEqual, assertNear, assertNearVector and then finishTest), scene, inputs (or add steps, same as in hbengine_play) and seconds with hbengine_patch, then hbengine_play {tests:"all"}. Asserts may also sit in game blueprints; packaging removes them.

## Other documents
- hbengine_find kind "asset" lists asset kinds; hbengine_create_asset makes one, hbengine_open reads it, hbengine_patch changes any field with JSON pointers.
- C++: files in Source are text documents; hbengine_patch {path,text} replaces the text. Then hbengine_cpp {action:"compile"} returns errors with file and line before you play.
- When C++ crashes in hbengine_play, error.cpp gives the function, file, line and call stack.
- Plugins: a folder Plugins/<Name>/ in the project with plugin.json and optional Content, Source, feature.js and runtime.js (see docs/FEATURES.md). hbengine_extensions lists them with their problems. Code runs only after the person approves it in the editor, and again after every code change; node keys and component types are "Name.key".
- The same change in many documents: an editor script EditorScripts/<name>.mjs (export default async function(hb): hb.call, hb.read, hb.edit, hb.progress, hb.args), run with hbengine_extensions {action:"run",name}. It needs the same approval.
- Two finished sample games are project templates: "하늘 등대" (3D) and "별 토끼" (2D). Their blueprints are good to read.
- Less common editor commands (build profiles, sequencer, asset move or delete) run through hbengine_call. content.delete moves the asset to the Recycle Bin.
- Opening or creating another project is done by the person, not through these tools.
`;
