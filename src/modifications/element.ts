import { getBrowserObject } from '@wdio/utils';
import type { WaitForOptions, WaitUntilOptions } from 'webdriverio';
import { getDeviceInfo } from '../info.js';

/** The W3C element identifier. WebdriverIO keeps this in step with `elementId`, so we do too. */
const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf';

/**
 * Element ids are only valid for the XML fetch they were resolved against, and `openRokuXML()`
 * replaces that document on every wait/matcher poll. Re-resolve the selector so the caller sees the
 * node as it is now, and report whether it is still there.
 *
 * Handing a dead id to a command instead makes WebdriverIO retry for the whole `waitforTimeout`
 * before throwing. On a miss the existing id is deliberately left alone, so that WebdriverIO's own
 * refetch can still recover the element: clearing it routes the next command through `implicitWait`
 * instead, which re-resolves with `$` and drops an `$$` element's index outright.
 */
async function resolveInCurrentXML(element: WebdriverIO.Element): Promise<boolean> {
  // React and shadow elements are located with react$$/shadow$$ rather than $/$$, so re-running
  // their selector here would query the wrong tree. Leave them to WebdriverIO, which branches on
  // these flags itself.
  if (element.isReactElement || element.isShadowElement) return Boolean(element.elementId);

  const parent = element.parent;
  const index = (element as WebdriverIO.Element & { index?: number }).index;
  // Elements taken from $$ keep their position, so re-resolve through the array to stay on the
  // same node rather than snapping back to the first match.
  let refetchedId: string | undefined;
  if (typeof index === 'number') {
    const matches = await parent.$$(element.selector);
    refetchedId = await matches[index]?.elementId;
  } else {
    refetchedId = (await parent.$(element.selector).getElement()).elementId;
  }

  if (!refetchedId) return false;
  element.elementId = refetchedId;
  (element as unknown as Record<string, string>)[ELEMENT_KEY] = refetchedId;
  return true;
}

export function applyElementModifications(browser: WebdriverIO.Browser) {
  browser.overwriteCommand(
    'click',
    async function () {
      console.error('click is not supported on Roku! You must navigate to the element manually.');
    },
    true,
  );

  browser.overwriteCommand(
    'doubleClick',
    async function () {
      console.error('doubleClick is not supported on Roku! You must navigate to the element manually.');
    },
    true,
  );

  browser.overwriteCommand(
    'moveTo',
    async function () {
      console.error('moveTo is not supported on Roku! You must navigate to the element manually.');
    },
    true,
  );

  // Overwrite waitUntil on Element
  browser.overwriteCommand(
    'waitUntil',
    async function (
      this: WebdriverIO.Element,
      origWaitFunction: Function,
      condition: () => unknown,
      options: WaitUntilOptions,
    ) {
      if (typeof condition !== 'function') {
        throw new Error('Condition is not a function');
      }

      const loadThenCheck = async () => {
        const browser = getBrowserObject(this);
        await browser.openRokuXML();
        return condition();
      };

      return origWaitFunction(loadThenCheck, options);
    },
    true,
  );

  browser.overwriteCommand(
    'isFocused',
    async function (this: WebdriverIO.Element, original: Function) {
      return (await this.getAttribute('focused')) == 'true';
    },
    true,
  );

  browser.addCommand(
    'waitForFocused',
    async function (this: WebdriverIO.Element, options: WaitForOptions = {}) {
      const { reverse = false, timeout, interval, timeoutMsg } = options;
      return this.waitUntil(
        async () => {
          const focused = await this.isFocused();
          return reverse ? !focused : focused;
        },
        {
          timeout,
          interval,
          timeoutMsg:
            timeoutMsg ??
            `element ("${this.selector}") still ${reverse ? 'is' : 'is not'} focused after ${timeout ?? 'default'}ms`,
        },
      );
    },
    { attachToElement: true },
  );

  browser.overwriteCommand(
    'isDisplayed',
    async function (
      this: WebdriverIO.Element,
      original: Function,
      commandParams: { withinViewport: boolean } = { withinViewport: false },
    ) {
      if (!(await resolveInCurrentXML(this))) {
        return false;
      }

      if ((await this.getAttribute('visible')) === 'false') return false;
      const bounds = await this.getAttribute('bounds');
      if (bounds === null) return false;

      if (!commandParams.withinViewport) return true;

      const response = await getDeviceInfo();
      const deviceInfo = await response.text();
      // Can be 1080p, 720p, 480p, or 480i
      const displayHeight = deviceInfo.match(/resolution>(\d+)[pi]<\/ui/);

      if (!displayHeight) {
        console.warn('Could not determine screen size. Considering element to be in viewport because it has a bounds.');
        return true;
      }

      const elementPosition = bounds.match(/{(\d+), (\d+), (\d+), (\d+)}/)!;
      const height = parseInt(displayHeight[0]);
      const element = {
        x: parseInt(elementPosition[0]),
        y: parseInt(elementPosition[1]),
        w: parseInt(elementPosition[2]),
        h: parseInt(elementPosition[3]),
      };

      if (element.x > height * (16 / 9) || element.y > height || element.x <= -element.w || element.y <= -element.h) {
        return false;
      }

      return true;
    },
    true,
  );

  browser.overwriteCommand(
    'waitForClickable',
    async function (this: WebdriverIO.Element, original: Function, options: WaitForOptions) {
      return this.waitForDisplayed(options);
    },
    true,
  );

  browser.overwriteCommand(
    'waitForStable',
    async function (this: WebdriverIO.Element, original: Function, options: WaitForOptions) {
      return this.waitForExist(options);
    },
    true,
  );

  browser.overwriteCommand(
    'getSize',
    async function (this: WebdriverIO.Element, original: Function, prop: 'width' | 'height') {
      if (!this.elementId) {
        const command = this.parent.$.bind(this.parent);
        this.elementId = (await command(this.selector as string).getElement()).elementId;
      }

      if (!this.elementId) {
        return false;
      }

      let position: { width: number; height: number };
      const bounds = await this.getAttribute('bounds');
      if (bounds === null) position = { width: 0, height: 0 };
      else {
        const positionValues = bounds.match(/(%d), (%d)}/)!;
        position = { width: parseInt(positionValues[0]), height: parseInt(positionValues[1]) };
      }

      if (prop) {
        return position[prop];
      }

      return position;
    },
    true,
  );

  browser.overwriteCommand(
    'getLocation',
    async function (this: WebdriverIO.Element, original: Function, prop?: 'x' | 'y') {
      if (!this.elementId) {
        const command = this.parent.$.bind(this.parent);
        this.elementId = (await command(this.selector as string).getElement()).elementId;
      }

      if (!this.elementId) {
        return false;
      }

      let position: { x: number; y: number };
      const bounds = await this.getAttribute('bounds');
      if (bounds === null) position = { x: -Infinity, y: -Infinity };
      else {
        const positionValues = bounds.match(/{(%d), (%d),/)!;
        position = { x: parseInt(positionValues[0]), y: parseInt(positionValues[1]) };
      }

      if (prop) {
        return position[prop];
      }

      return position;
    },
    true,
  );
}
