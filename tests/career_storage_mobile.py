"""Run against the web server with the preceding published HTML as an argument."""
import os
import sys

from playwright.sync_api import expect, sync_playwright


def check_storage(page, old_html):
    base = "http://127.0.0.1:3000"
    old = base + "/old-release-test"
    page.route(old, lambda route: route.fulfill(path=old_html, content_type="text/html"))
    page.goto(old)
    page.locator("#advance").tap()
    expect(page.locator("#status")).to_contain_text("Hafta 2")
    page.goto(base)
    expect(page.locator("#status")).to_contain_text("Hafta 2")

    page.evaluate("""() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'football-agent-career-v1' && JSON.parse(value).version === 1) {
          throw new DOMException('Test quota exhausted', 'QuotaExceededError');
        }
        return set.call(this, key, value);
      };
    }""")
    page.locator("#advance").tap()
    expect(page.locator("#status")).to_contain_text("Hafta 3")
    assert page.evaluate("JSON.parse(localStorage.getItem('football-agent-career-v1')).storage") == "indexedDB"
    page.evaluate("""async () => {
      const { readLargeCareer, writeLargeCareer } = await import('./career-storage.mjs');
      const key = 'football-agent-career-v1';
      const previous = await readLargeCareer(key);
      previous.storageTestPadding = 'x'.repeat(2100000);
      await writeLargeCareer(key, JSON.stringify(previous));
    }""")
    page.reload()
    expect(page.locator("#status")).to_contain_text("Hafta 3")
    page.locator("#advance").tap()
    expect(page.locator("#status")).to_contain_text("Hafta 4")

    result = page.evaluate("""async () => {
      const { writeLargeCareer, readLargeCareer, careerBackupKey } = await import('./career-storage.mjs');
      const key = 'football-agent-career-v1';
      const originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, slot) {
        const request = originalPut.call(this, value, slot);
        if (slot === key) this.transaction.abort();
        return request;
      };
      let rejected = false;
      try {
        await writeLargeCareer(key, JSON.stringify({ version: 1, dataset: 'Players2', week: 5 }));
      } catch {
        rejected = true;
      } finally {
        IDBObjectStore.prototype.put = originalPut;
      }
      const saved = await readLargeCareer(key);
      const backup = await readLargeCareer(careerBackupKey(key));
      return [rejected, saved.week, backup.week];
    }""")
    assert result == [True, 4, 3]
    page.reload()
    expect(page.locator("#status")).to_contain_text("Hafta 4")
    page.evaluate("""async () => {
      const { writeLargeCareer } = await import('./career-storage.mjs');
      await writeLargeCareer('football-agent-career-v1', '{');
    }""")
    page.reload()
    expect(page.locator("#status")).to_contain_text("Hafta 4")
    expect(page.locator("#notice")).to_contain_text("Son sağlam kariyer kaydı açıldı")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        for engine, device in (("chromium", "Pixel 7"), ("webkit", "iPhone 13")):
            path = os.environ.get("CHROMIUM_PATH") if engine == "chromium" else None
            browser = getattr(playwright, engine).launch(executable_path=path)
            try:
                check_storage(browser.new_page(**playwright.devices[device]), sys.argv[1])
                print(f"{engine} / {device}: passed", flush=True)
            finally:
                browser.close()
