'use strict';
BlackmiSDK.games.register({
  id:'archers',name:'弓箭手们',en:'Archers',color:'#2b7965',mark:'↗',
  minPlayers:2,maxPlayers:2,createMatch:options=>ArcherRules.createMatch(options),
  mount:ArcherController.mountOnline
});
BlackmiSDK.apps.register({
  id:'archers-local',name:'弓箭手们 · 本地',en:'Archers Local',icon:'apps',color:'#2b7965',wide:true,
  mount:ArcherController.mountOffline
});
