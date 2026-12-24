// What an AI client should know before building a game here. Sent as the MCP prompt and resource; `instructions` is the short form.
export const instructions=`HBEngine is a 2D/2.5D/3D game engine; these tools edit the open project and test it without a window.
Work in this order: hbengine_status -> hbengine_find (nodes, components, object kinds) -> hbengine_scene_write and hbengine_blueprint_write (many changes in one call) -> hbengine_play (read logs, errors and final state) -> hbengine_screenshot -> hbengine_validate -> hbengine_save.
Never guess node keys, pin names or component properties: look them up with hbengine_find. Edits are undoable (hbengine_history) and stay unsaved until hbengine_save; hbengine_play already includes unsaved edits.
Units: metres, seconds, degrees. Y is up, an actor's forward is +Z. Paths are project relative, for example Assets/Scenes/Level1.hbscene.json. Read the resource hbengine://guide for recipes.`;
export const guide=`# Building a game in HBEngine through MCP

## Order of work
1. hbengine_status: project, startup scene, unsaved documents.
2. hbengine_find: exact node keys with pins, component properties with ranges, object kinds, asset kinds.
3. hbengine_scene_write: add, modify and remove objects in one undoable edit. Give new objects a readable id ("Goal") so blueprints can refer to it.
4. hbengine_blueprint_write: variables, nodes and connections in one undoable edit. Attach it with hbengine_scene_write modify {object, blueprint}.
5. hbengine_play: run seconds with scripted keys, read logs, error.node and the final state of watched objects. Fix, repeat.
6. hbengine_screenshot, hbengine_validate, hbengine_save.

## World
- Metres, seconds, degrees. Right-handed axes, Y up. An actor's forward is +Z, so rotation [0,90,0] faces +X. Cameras look along their own -Z.
- 2D games use the XY plane, the 2D components (SpriteRenderer, Rigidbody2D, BoxCollider2D …) and an orthographic Camera.
- position, rotation and scale of a child are relative to its parent.
- Folders: Assets/Scenes, Assets/Blueprints, Assets/Materials, Source (C++). The game starts in the project's startup scene.

## Blueprints
- A graph starts at an event node (beginPlay, tick, input, beginOverlap …). Exec pins (exec, then, true, false …) decide order; one exec output goes to one node, use sequence to split.
- Object pins take "self", an object id, or a connection. A blueprint attached to an object runs once per object, and "self" is that object.
- Connections are written "tick.then -> move.exec". "tick -> move" is the same for exec pins. One field of a vector pin is "pos.return.x".
- int/float/bool to string and int to float are converted automatically.
- A function can have local variables (hbengine_blueprint_write view + locals). Every call starts from their defaults, recursive calls included.
- Multiply speeds by the tick delta so movement does not depend on the frame rate.

## Recipes
Move while a key is held (blueprint on the moving object):
  nodes: tick; right {key:"inputKeyDown",inputs:{key:"D"}}; if {key:"branch"}; step {key:"multiply",inputs:{b:4}}; offset {key:"vec3"}; move {key:"translate",inputs:{target:"self"}}
  connections: tick -> if; right.return -> if.condition; if.true -> move.exec; tick.delta -> step.a; step.return -> offset.x; offset.return -> move.value
Walkable player: add kind "character" and set components {"CharacterMovement":{"autoPossess":true}}; keyboard movement and jump then work without a blueprint.
Trigger area: add kind "trigger"; its blueprint uses beginOverlap; the other object needs a collider and a Rigidbody.
Do something once: put doOnce between the event and the action.
Camera that follows: Camera component followTarget (object id) and followOffset.
Show text: find "widget" nodes, or the TextRender component for text in the world.
Print state to check a game: print; its messages come back in hbengine_play logs.

## Testing
- hbengine_play {seconds:2, inputs:[{key:"D",at:0,until:1.5}], watch:["Player"]} returns ok, logs, error and objects. Time steps are fixed at 1/60 s, so runs repeat exactly.
- error.node, error.blueprint and error.object say which node failed for which object.
- trace:{blueprint,object} lists the nodes that ran with their values: use it when a graph does nothing or takes the wrong branch. breakpoints:[{blueprint,node,step:"over",count:5}] shows variables at one node and the nodes after it.
- sampleEvery records positions during the run (jump arcs, patrols).
- Keep behaviour checked: hbengine_create_asset {kind:"gametest"} makes a test asset. Set its blueprint (a test-only blueprint using assertTrue, assertEqual, assertNear, assertNearVector and then finishTest), scene, inputs and seconds with hbengine_patch, then hbengine_play {tests:"all"}. Asserts may also sit in game blueprints; packaging removes them.

## Other documents
- hbengine_find kind "asset" lists asset kinds; hbengine_create_asset makes one, hbengine_open reads it, hbengine_patch changes any field with JSON pointers.
- C++: files in Source are text documents; hbengine_patch {path,text} replaces the text. Then hbengine_cpp {action:"compile"} returns errors with file and line before you play.
- When C++ crashes in hbengine_play, error.cpp gives the function, file, line and call stack.
- Plugins: a folder Plugins/<Name>/ in the project with plugin.json and optional Content, Source, feature.js and runtime.js (see docs/FEATURES.md). hbengine_extensions lists them with their problems. Code runs only after the person approves it in the editor, and again after every code change; node keys and component types are "Name.key".
- The same change in many documents: an editor script EditorScripts/<name>.mjs (export default async function(hb): hb.call, hb.read, hb.edit, hb.progress, hb.args), run with hbengine_extensions {action:"run",name}. It needs the same approval.
- Less common editor commands (build profiles, sequencer, widgets, asset move or delete) run through hbengine_call. content.delete moves the asset to the Recycle Bin.
- Opening or creating another project is done by the person, not through these tools.
`;
