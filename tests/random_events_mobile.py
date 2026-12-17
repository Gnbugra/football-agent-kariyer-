"""Run mobile event checks against the web server."""
import os

from playwright.sync_api import expect, sync_playwright


SAVE_KEY = "football-agent-career-v1"


def check_events(page, url):
    page.goto(url)
    expect(page.locator("#advance")).to_be_enabled()
    page.evaluate("""async key => {
      const {chance, newCareer} = await import('./engine.mjs');
      const seed = Array.from({length: 100}, (_, id) => id).find(id => chance(id + 842) < 0.08);
      const career = newCareer('Players2', seed);
      career.week = 3;
      career.cash = 21200000;
      career.systems.activeLeagues = [];
      localStorage.setItem(key, JSON.stringify(career));
    }""", SAVE_KEY)
    page.reload()
    page.locator("#advance").tap()
    event = page.get_by_role("dialog", name="Rastgele olay")
    expect(event).to_be_visible()
    expect(event).to_contain_text("vergi kaçırdığı")
    context = page.context
    page.close()
    page = context.new_page()
    page.goto(url)
    event = page.get_by_role("dialog", name="Rastgele olay")
    expect(event).to_be_visible()
    expect(event.get_by_role("button", name="Evet, devam edelim")).to_contain_text("1.300.000")
    expect(event.get_by_role("button", name="Böyle bir şey olmaz")).to_contain_text("1.000.000")
    event.get_by_role("button", name="Sonra karar ver").tap()
    expect(event).not_to_be_visible()
    page.reload()
    expect(page.locator("#advance")).to_be_enabled()
    expect(event).not_to_be_visible()
    page.get_by_role("link", name="Haberler", exact=True).tap()
    before = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    page.get_by_role("button", name="Böyle bir şey olmaz").tap()
    expect(page.get_by_text("Reddedildi", exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_text("Reddedildi", exact=True)).to_be_visible()
    after = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    assert after["cash"] == before["cash"] - 1000000
    assert after["respect"] == before["respect"] + 1


def check_player_event(page):
    page.goto("http://127.0.0.1:3000/")
    page.evaluate("""async key => {
      const {chance, newCareer, profile} = await import('./engine.mjs');
      const world = await fetch('./world.json').then(response => response.json());
      const seed = Array.from({length: 100}, (_, id) => id).find(id => chance(id + 974) < 0.25 && chance(id + 842) >= 0.08);
      const career = newCareer('Players2', seed);
      const player = world.Players2.find(player => player.id === 70700);
      career.week = 3;
      career.cash = 100000;
      career.systems.activeLeagues = [];
      career.players[player.id] = {...profile(career, player), signed: true, trust: 140, ability: 47, form: 45, salary: 1515000};
      localStorage.setItem(key, JSON.stringify(career));
    }""", SAVE_KEY)
    page.reload()
    page.locator("#advance").tap()
    dialog = page.get_by_role("dialog", name="Rastgele olay")
    expect(dialog).to_contain_text("Francisco Petrasso")
    dialog.get_by_role("button", name="Francisco Petrasso", exact=True).tap()
    expect(page.locator("#player-title")).to_have_text("Francisco Petrasso")
    page.get_by_role("button", name="Kapat", exact=True).tap()
    expect(dialog).to_be_visible()
    accept = dialog.get_by_role("button", name="Elimden geleni yapacağım")
    expect(accept).to_contain_text("46.300")
    expect(accept).to_contain_text("143 → 153")
    expect(dialog.get_by_role("button", name="Bir şey olmaz")).to_contain_text("47 → 46")
    before = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    accept.tap()
    expect(dialog).not_to_be_visible()
    page.reload()
    expect(page.locator("#advance")).to_be_enabled()
    expect(dialog).not_to_be_visible()
    after = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    assert after["cash"] == before["cash"] - 46300
    assert after["players"]["70700"]["trust"] == before["players"]["70700"]["trust"] + 10
    assert after["players"]["70700"]["ability"] == 47


def check_risky_offer(page):
    page.goto("http://127.0.0.1:3000/")
    page.evaluate("""async key => {
      const {chance, newCareer} = await import('./engine.mjs');
      const seed = Array.from({length: 100}, (_, seed) => seed).find(seed => chance(3 + seed) > 2 / 3);
      const career = newCareer('Players2', seed);
      career.week = 3;
      career.systems.activeLeagues = [];
      localStorage.setItem(key, JSON.stringify(career));
    }""", SAVE_KEY)
    page.reload()
    page.locator("#advance").tap()
    dialog = page.get_by_role("dialog", name="Rastgele olay")
    expect(dialog).to_contain_text("Şike")
    expect(dialog.get_by_role("button", name="Kabul et")).to_contain_text("Saygınlık · −4")
    expect(dialog.get_by_role("button", name="Reddet")).not_to_contain_text("Saygınlık")
    dialog.get_by_role("button", name="Reddet").tap()
    expect(dialog).not_to_be_visible()
    saved = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    assert saved["respect"] == 10


if __name__ == "__main__":
    with sync_playwright() as playwright:
        for engine, device in (("chromium", "Pixel 7"), ("webkit", "iPhone 13")):
            path = os.environ.get("CHROMIUM_PATH") if engine == "chromium" else None
            browser = getattr(playwright, engine).launch(executable_path=path)
            try:
                context = browser.new_context(**playwright.devices[device])
                context.set_default_timeout(10000)
                check_events(context.new_page(), "http://127.0.0.1:3000/")
                check_player_event(context.new_page())
                check_risky_offer(context.new_page())
                print(f"{engine} / {device}: passed", flush=True)
            finally:
                browser.close()
