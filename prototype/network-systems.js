// How the state of other engine systems travels with a replicated object. read runs on the server and gives JSON per
// field; apply runs on a client and starts the same thing there. holds: the system moves the object itself right now.
export function networkSystems(){return {read(){return {};},apply(){return false;},holds(){return false;}};}
