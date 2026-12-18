"""Generate a test bundle from the existing deployed HTML, without altering index.html."""
from pathlib import Path
from urllib.parse import urlparse
import re, json, base64, sys, os

if len(sys.argv) != 3:
    sys.exit('Usage: FA_CLOUD_URL=https://project.supabase.co FA_PUBLIC_KEY=sb_publishable_... python build.py base.html output.html')
source, output = sys.argv[1:]
endpoint = os.environ["FA_CLOUD_URL"]
key = os.environ["FA_PUBLIC_KEY"]
if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+",key): sys.exit("Use a publishable key only")
url = urlparse(endpoint)
if url.scheme != 'https' or not url.hostname or url.path not in ('','/') or url.username or url.password or url.query or url.fragment:
    sys.exit('Expected an HTTPS project endpoint.')
source, output = Path(source), Path(output)
if source.resolve() == output.resolve():
    sys.exit('Use a separate output file.')
folder = Path(__file__).parent
html = source.read_text()
matcher = re.search(r'<script type="importmap">\s*(.*?)</script>', html, re.S)
cfg = json.loads(matcher[1])
def put(name, value):
    cfg['imports'][name] = 'data:text/javascript;base64,' + base64.b64encode(value.encode()).decode()
put('football-agent/cloud-ui.mjs', (folder/'cloud-ui.bundle.js').read_text())
path = 'football-agent/app.mjs'
app = base64.b64decode(cfg['imports'][path].split(',',1)[1]).decode()
app = 'import { installCareerCloud } from "football-agent/cloud-ui.mjs";\n'+app
def once(first, second):
    global app
    assert app.count(first)==1, first
    app=app.replace(first,second)
once('let importingCareer = false;', 'let importingCareer = false;\nlet cloudCareer;\nlet applyingCloud = false;\nlet cloudPersistedRevision = 0;')
once('function save() {', '''function save() {
  const operation = persistLocal();
  const savedRevision = career.storageRevision;
  const fromCloud = applyingCloud;
  void operation.then(ok => { if (ok) cloudPersistedRevision=Math.max(cloudPersistedRevision,savedRevision); if (ok && !fromCloud) cloudCareer?.afterLocalSave(); }).catch(() => {});
  return operation;
}
function persistLocal() {''')
once("  if (!button || !world) return;", "  if (!button || !world || importingCareer) return;")
once("  if (!world || advancing || !confirm(", "  if (!world || advancing || importingCareer || !confirm(")
once("  openEventPrompt();\n} catch (error) {", '''  openEventPrompt();
  cloudPersistedRevision=career.storageRevision??0;
  const cloudRoot=document.getElementById('private-cloud-career');
  try { cloudCareer=installCareerCloud('''+json.dumps(endpoint)+''', '''+json.dumps(key)+''', cloudRoot, {
    async read(wantBlob=true) {
      const current=career;
      const snapshot={revision:current.storageRevision??0,lineage:current.dataset+':'+(current.systems?.seed??'legacy')};
      if(wantBlob && cloudPersistedRevision!==snapshot.revision && snapshot.revision!==0) throw new Error('Cihaz kaydı henüz tamamlanmadı.');
      if(wantBlob) snapshot.blob=(await makeCareerBackup(JSON.stringify(current))).blob;
      return snapshot;
    },
    async replace(blob, expected) {
      const data=await readCareerBackup(blob);
      if(!data || data.version!==1 || !Object.hasOwn(datasets,data.dataset)
         || !Number.isInteger(data.year) || data.year<datasets[data.dataset] || data.year>2200
         || !Number.isInteger(data.week) || data.week<1 || data.week>52 || !Number.isFinite(data.cash) || !Number.isFinite(data.respect)
         || !data.players || typeof data.players!=='object' || Array.isArray(data.players)
         || !data.systems || typeof data.systems!=='object' || !Array.isArray(data.logs)
         || !data.holdings || !data.facilities)throw new Error('Bulut kariyer kaydı geçersiz.');
      if(advancing||managed||resolvingEvent||importingCareer||dialog.open||eventDialog.open||(career.storageRevision??0)!==expected)return null;
      const before=career, beforeWorld=world;
      applyingCloud=true;importingCareer=true;
      try {
        career=restoreCareer(data);
        career.storageRevision=Math.max(career.storageRevision??0,expected);
        world=careerWorld(baseForCareer(),career);
        repairClubDivisions(world,career);
        seedLeagueRosters(world,career);
        ensureLeagueRosterCoverage(world,career);
        setupClubEconomy(world,career,rosterIndex(world,career));
        normalizeClubGovernance(world,career);
        normalizeLoanTimeline(world,career);
        migrateManagerLeagueRecords(world,career);
        if(!await save())throw new Error('Bu cihaz bulut kaydını yazamadı.');
      }catch(error){career=before;world=beforeWorld;throw error;}
      finally{applyingCloud=false;importingCareer=false;}
      try { localStorage.removeItem(liveSaveKey); } catch {}
      $('#dataset').value=career.dataset;
      $('#career-difficulty').value=career.systems.difficulty??'normal';
      filter='';page=0;archiveYear=undefined;cupYear=undefined;coachesPage=0;
      render();
      return career.storageRevision;
    },
  }); } catch (cloudError) { console.warn("Bulut kayıt başlatılamadı.",cloudError); }
} catch (error) {''')
put(path, app)
html = html[:matcher.start(1)] + json.dumps(cfg,separators=(',',':'),ensure_ascii=False) + html[matcher.end(1):]
html, n = re.subn(r'(<input[^>]*id="career-file"[^>]*>)',r'\1\n        <section id="private-cloud-career" hidden aria-label="Bulut kariyeri"></section>',html)
assert n==1
output.write_text(html)
