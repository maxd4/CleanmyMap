import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BadgeEmblem } from "./badge-emblem";
const render=(missionId:string,rank:number,acquired=true)=>renderToStaticMarkup(createElement(BadgeEmblem,{missionId,rank,acquired,label:"Mission grade "+rank}));
describe("BadgeEmblem",()=>{
  it("uses a stable mission icon and different frames for Mohs and a role",()=>{
    const impact=render("mohs_butts",3);
    const role=render("terrain_specialization:cigarette_butts",3);
    expect(impact).toContain('data-badge-scale="mohs"');
    expect(role).toContain('data-badge-scale="participant"');
    expect(impact).toContain('data-badge-material="calcite"');
    expect(role).toContain('data-badge-material="silver"');
    expect(impact).toContain('aria-label="Mission grade 3"');
  });
  it("preserves the mission even for a locked grade",()=>{
    const markup=render("organisation",5,false);
    expect(markup).toContain('data-badge-material="locked"');
    expect(markup).toContain('data-badge-mission="organisation"');
    expect(markup).not.toContain('data-badge-material="emerald"');
  });
});
