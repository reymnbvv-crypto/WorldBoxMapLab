'use strict';
// The v17 world starts from a new record. A local template can supply rules,
// zoom and a checked empty database, never the player's profile or history.
MapLab.blankV17 = (() => {
  const {archive,world,palette}=MapLab;
  // In the reference format an enabled law omits boolVal.
  const laws=[
    'spread_trees','spread_fungi','spread_plants','-spread_fast_trees','-spread_fast_fungi',
    '-spread_fast_plants','-spread_density_high','-exploding_mushrooms','entanglewood',
    '-bark_bites_back','-plants_tickles','-root_pranks','-nectar_nap','-gene_spaghetti',
    '-mutant_box','-glitched_noosphere','-drop_of_thoughts','diplomacy','rites',
    '-peaceful_monsters','hunger','vegetation_random_seeds','-roots_without_borders',
    'grow_minerals','grow_grass','biome_overgrowth','terramorphing','kingdom_expansion',
    'old_age','animals_spawn','animals_babies','rebellions','border_stealing','erosion',
    '-forever_lava','-forever_cold','disasters_nature','clouds','evolution_events','disasters_other',
    '-rat_plague','-angry_civilians','civ_babies','civ_migrants','-forever_tumor_creep',
    'civ_army','-civ_limit_population_100','-gaias_covenant','-cursed_world'
  ].map(key=>({name:'world_law_'+key.replace(/^-/,''),
    ...(key.startsWith('-')?{boolVal:false}:{})}));
  for(const age of ['hope','sun','dark','tears','moon','chaos','wonders','ice','ash','despair','unknown'])
    laws.push({name:'age_'+age});
  const empty=['fire','conwayEater','conwayCreator','frozen_tiles','tiles','cities','actors_data',
    'buildings','kingdoms','clans','alliances','wars','plots','relations','cultures','books',
    'subspecies','languages','religions','families','armies','items'];

  async function localRules(source) {
    archive.check(source.template,'請選擇完整的版本 17 全深海空白範本。');
    const obj=JSON.parse(archive.dec.decode(await archive.inflate(source.files['map.wbox'])));
    const list=obj.worldLaws?.list;
    archive.check(Array.isArray(list)&&list.length===laws.length&&
      list.every(law=>law && (law.boolVal===undefined||typeof law.boolVal==='boolean')),
      '自選範本的世界法則格式不相容。');
    const rules=new Map(list.map(rule=>[rule.name,rule.boolVal!==false]));
    archive.check(laws.every(({name})=>rules.has(name)),'自選範本的世界法則與內建版本不符。');
    return {zoom:obj.camera_zoom,list:laws.map(({name})=>rules.get(name)?{name}:{name,boolVal:false})};
  }
  return async function blankV17(source) {
    const {list,zoom}=source?await localRules(source):{list:laws,zoom:300};
    const db=source?source.files['map_stats.s3db']:
      await archive.inflate(Uint8Array.from(atob(MapLab.statsV17),c=>c.charCodeAt(0)));
    const header={saveVersion:17,width:6,height:6,mapStats:{
      name:'WB-Blank',description:'',player_name:'',player_mood:'',custom_data:{},
      world_time:0,history_current_year:-1,world_age_id:'age_hope',
      current_world_ages_duration:3000,current_age_progress:0,
      world_ages_slots:['age_hope','age_dark','age_hope','age_unknown','age_hope','age_hope','age_wonders','age_unknown'],
      // Fixed placeholder, independent of the sample, the clock and the terrain seed.
      life_dna:2000010100
    }};
    const ocean=world.measure(384,384,['deep_ocean'],new Uint16Array(384*384));
    const obj={...header,hotkey_tabs_data:{},camera_pos_x:192,camera_pos_y:192,camera_zoom:zoom,
      worldLaws:{list},tileMap:ocean.map,...world.encode(ocean)};
    for(const key of empty)obj[key]=[];
    const img=palette.render(ocean);
    const files={
      'map.wbox':await archive.deflate(archive.utf.encode(JSON.stringify(obj))),
      'map.meta':archive.utf.encode(JSON.stringify({...header,modsActive:[],timestamp:0})),
      'map_stats.s3db':db,
      'preview.png':await palette.png(img),
      'preview_small.png':await palette.png(img,32)
    };
    const blank=await world.load(files);
    archive.check(blank.template,'空白範本校驗失敗，請確認離線版檔案完整。');
    return blank;
  };
})();
