import { expect, MatcherContext } from 'expect';
import { getConfig } from 'expect-webdriverio';
import type { AssertionHookParams } from 'expect-webdriverio';

type WdioElementMaybePromise = Promise<WebdriverIO.Element> | WebdriverIO.Element;
type MatcherPartial<T> = ExpectWebdriverIO.PartialMatcher<T> & {
  sample?: T;
  asymmetricMatch(actual: T): boolean;
  toString(): string;
  $$typeof?: symbol | number;
};
type MatcherTextValue = string | RegExp | MatcherPartial<string>;

export function applyMatcherModifications() {
  //@ts-expect-error Listed as necessary in wdio docs
  if (global.expect.expect !== undefined) {
    //@ts-expect-error Listed as necessary in wdio docs
    global.expect = global.expect.expect;
  }

  // We need to override all the matchers used so the xml gets fetched each iteration
  expect.extend({
    async toBeDisplayed(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toBeDisplayed',
        actual,
        async (element: WebdriverIO.Element) => {
          return (await element.isDisplayed()) === true;
        },
        'be',
        'displayed',
        options,
      );
    },
    async toBeEnabled(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toBeEnabled',
        actual,
        async (element: WebdriverIO.Element) => {
          return (await element.isDisplayed()) === true;
        },
        'be',
        'enabled',
        options,
      );
    },
    async toBeDisplayedInViewport(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toBeDisplayedInViewport',
        actual,
        async (element: WebdriverIO.Element) => {
          return (await element.isDisplayed({ withinViewport: true })) === true;
        },
        'be',
        'displayed in viewport',
        options,
      );
    },
    async toBeClickable(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toBeClickable',
        actual,
        async (element: WebdriverIO.Element) => {
          return (await element.isDisplayed()) === true;
        },
        'be',
        'clickable',
        options,
      );
    },
    async toBeExisting(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(this, 'toBeExisting', actual, expectToExist, 'be', 'existing', options);
    },
    async toBePresent(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(this, 'toBePresent', actual, expectToExist, 'be', 'present', options);
    },
    async toExist(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(this, 'toExist', actual, expectToExist, '', 'exist', options);
    },
    async toBeFocused(
      actual: WdioElementMaybePromise,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toBeFocused',
        actual,
        async (element: WebdriverIO.Element) => {
          return await element.isFocused();
        },
        'be',
        'focused',
        options,
      );
    },
    async toHaveSize(
      actual: WdioElementMaybePromise,
      expected: { width: number; height: number },
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveSize',
        actual,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return size.width === expected.width && size.height === expected.height;
        },
        'have',
        `size w: ${expected.width}, h: ${expected.height}`,
        options,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return `w: ${size.width}, h:${size.height}`;
        }
      );
    },
    async toHaveWidth(
      actual: WdioElementMaybePromise,
      expected: number,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveWidth',
        actual,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return size.width === expected;
        },
        'have',
        `width ${expected}`,
        options,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return size.width.toString();
        },
      );
    },
    async toHaveHeight(
      actual: WdioElementMaybePromise,
      expected: number,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveHeight',
        actual,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return size.height === expected;
        },
        'have',
        `height ${expected}`,
        options,
        async (element: WebdriverIO.Element) => {
          const size = await element.getSize();
          return size.height.toString();
        },
      );
    },
    async toHaveChildren(
      actual: WdioElementMaybePromise,
      expected?: number | ExpectWebdriverIO.NumberOptions,
      options: ExpectWebdriverIO.CommandOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveChildren',
        actual,
        async (element: WebdriverIO.Element) => {
          const children = await element.getAttribute('children');
          let childCount = 0;
          if (children) childCount = parseInt(children);

          if (expected === undefined) return childCount !== 0;

          if (typeof expected == 'number') {
            return childCount === expected;
          }

          return compareNumbers(childCount, expected);
        },
        'have',
        `children`,
        options,
        async (element: WebdriverIO.Element) => {
          const children = await element.getAttribute('children');
          let childCount = 0;
          if (children) childCount = parseInt(children);
          return childCount.toString();
        }
      );
    },
    async toHaveAttribute(
      actual: WdioElementMaybePromise,
      attribute: string,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveAttribute',
        actual,
        expectToHaveAttr.bind(this, attribute, value, options),
        'have',
        attributeExpectation(`attribute ${attribute}`, value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute(attribute))?.toString() ?? '';
        }
      );
    },
    async toHaveAttr(
      actual: WdioElementMaybePromise,
      attribute: string,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveAttribute',
        actual,
        expectToHaveAttr.bind(this, attribute, value, options),
        'have',
        attributeExpectation(`attr ${attribute}`, value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute(attribute))?.toString() ?? '';
        }
      );
    },
    async toHaveElementProperty(
      actual: WdioElementMaybePromise,
      attribute: string,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveElementProperty',
        actual,
        expectToHaveAttr.bind(this, attribute, value, options),
        'have',
        attributeExpectation(`element property ${attribute}`, value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute(attribute))?.toString() ?? '';
        }
      );
    },
    async toHaveElementClass(
      actual: WdioElementMaybePromise,
      value: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveElementClass',
        actual,
        expectToHaveAttr.bind(this, 'name', value, options),
        'have',
        attributeExpectation('element class', value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute('name'))?.toString() ?? '';
        }
      );
    },
    async toHaveClass(
      actual: WdioElementMaybePromise,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveClass',
        actual,
        expectToHaveAttr.bind(this, 'name', value, options),
        'have',
        attributeExpectation('class', value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute('name'))?.toString() ?? '';
        }
      );
    },
    async toHaveId(
      actual: WdioElementMaybePromise,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveId',
        actual,
        expectToHaveAttr.bind(this, 'name', value, options),
        'have',
        attributeExpectation('id', value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute('name'))?.toString() ?? '';
        }
      );
    },
    async toHaveText(
      actual: WdioElementMaybePromise,
      value?: MatcherTextValue,
      options: ExpectWebdriverIO.StringOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveText',
        actual,
        expectToHaveAttr.bind(this, 'text', value, options),
        'have',
        attributeExpectation('text', value),
        options,
        async (element:WebdriverIO.Element) => {
          return (await element.getAttribute('text'))?.toString() ?? '';
        }
      );
    },
    async toHaveHTML(
      actual: WdioElementMaybePromise,
      value: MatcherTextValue,
      options: ExpectWebdriverIO.HTMLOptions = getConfig() as ExpectWebdriverIO.DefaultOptions,
    ) {
      return genericMatcher(
        this,
        'toHaveHTML',
        actual,
        async (element: WebdriverIO.Element) => {
          const html = (await element.getHTML(options)) as string;
          return compareText(html, value, options).result;
        },
        'have',
        attributeExpectation('HTML', value),
        options,
        async (element: WebdriverIO.Element) => {
          const html = (await element.getHTML(options)) as string;
          return html;
        },
      );
    },
  });
}

/** Reusable function for exist-related matchers */
async function expectToExist(element: WebdriverIO.Element) {
  return (await element.isExisting()) === true;
}

/** Reusable function for attribute-related matchers */
async function expectToHaveAttr(
  attribute: string,
  value: MatcherTextValue | undefined,
  options: ExpectWebdriverIO.StringOptions,
  element: WebdriverIO.Element,
) {
  const attr = await element.getAttribute(attribute);

  if (value === undefined) return attr !== null;
  if (attr === null) return false;

  return compareText(attr, value, options).result;
}

function attributeExpectation(expectation:string, value?: MatcherTextValue) {
  if (value === undefined) return expectation;
  let valueString = value.toString();
  if (isStringContainingMatcher(value)) {
    valueString = value.sample ?? value.toString();
  }
  return `${expectation} as ${valueString}`;
}

/**
 * A node that has left the XML cannot hold any property, so report it as false without running the
 * check. Negative assertions (`not.toHaveText`) then pass as soon as it disappears, while positive
 * ones keep polling in case it comes back and fail with their normal message.
 *
 * `isExisting()` re-runs the selector rather than trusting a cached elementId, and is exempt from
 * WebdriverIO's implicit wait, so for a top-level selector it answers this without the retry stall
 * that handing a dead id to `check` would trigger. A chained element whose parent has also left the
 * XML still falls back to WebdriverIO's own refetch, and so can still take the slow path. Note the
 * check matches on selector alone, so it does not distinguish positions within a `$$` result.
 */
async function checkPresent(
  check: (element: WebdriverIO.Element) => Promise<boolean>,
  element: WebdriverIO.Element,
): Promise<boolean> {
  if (element.selector && !(await element.isExisting())) return false;
  return check(element);
}

/** Reading the actual value for a failure message must not stall when the node is gone. */
async function describeActual(
  getActual: (element: WebdriverIO.Element) => Promise<string>,
  element: WebdriverIO.Element,
): Promise<string> {
  if (element.selector && !(await element.isExisting())) return 'no longer present in the XML';
  return getActual(element);
}

/**
 * Wraps up the matcher with wdio hooks and accounts for isNot
 *
 * @param context Should be 'this' within a matcher
 * @param name The name of the matcher
 * @param actual The element being matched
 * @param check The function to call to check if it matches
 * @param verb The verb in the expectation, usually "be" or "have"
 * @param expectation The expectation being checked. For example, "toBeDisplayed" is expecting "displayed".
 * @param options The ExpectWebdriverIO options used for the matcher
 * @returns The result for expect
 */
async function genericMatcher(
  context: MatcherContext,
  name: AssertionHookParams['matcherName'],
  actual: WdioElementMaybePromise,
  check: (element: WebdriverIO.Element) => Promise<boolean>,
  verb: string,
  expectation: string,
  options: ExpectWebdriverIO.DefaultOptions,
  getActual?: (element: WebdriverIO.Element) => Promise<string>
) {
  const element = await actual;

  await options.beforeAssertion?.({
    matcherName: name,
    options,
  });

  let passing:boolean;
  try {
    passing = await element.waitUntil(async () => (await checkPresent(check, element)) === !context.isNot) === true;
  } catch {
    passing = false;
  };

  const valid = passing === !context.isNot;

  const displayName = typeof element.selector === 'string' ? element.selector : '<fn>';

  let actualValue = "";
  if (!valid && getActual !== undefined) {
    actualValue = await describeActual(getActual, element);
  }

  const result = {
    el: element,
    pass: passing ? !context.isNot : !!context.isNot,
    message: () => {
      if (!valid && getActual !== undefined) {
        return `expected ${displayName} to ${context.isNot ? 'not ' : ''}${verb} ${expectation}, actual: ${actualValue}`
      }
      return `expected ${displayName} to ${context.isNot ? 'not ' : ''}${verb} ${expectation}`
    },
  };

  await options.afterAssertion?.({
    matcherName: name,
    options,
    result,
  });

  return result;
}

// Below are functions from expect-webdriverio that are not exported
// https://github.com/webdriverio/expect-webdriverio/blob/main/src/utils.ts

/**
 * Checks whether the given number matches with the given NumberOptions
 *
 * @param actual The number to check
 * @param options The options defining what a passing number is
 * @returns Whether the number fits the options
 */
const compareNumbers = (actual: number, options: ExpectWebdriverIO.NumberOptions = {}): boolean => {
  // Equals case
  if (typeof options.eq === 'number') {
    return actual === options.eq;
  }

  // Greater than or equal AND less than or equal case
  if (typeof options.gte === 'number' && typeof options.lte === 'number') {
    return actual >= options.gte && actual <= options.lte;
  }

  // Greater than or equal case
  if (typeof options.gte === 'number') {
    return actual >= options.gte;
  }

  // Less than or equal case
  if (typeof options.lte === 'number') {
    return actual <= options.lte;
  }

  return false;
};

/**
 * Checks whether the given string matches the expected value considering the given StringOptions
 *
 * @param actual The string to check
 * @param expected What the string should match
 * @param param2 Options to apply to the string
 * @returns Whether the string matches the expectation
 */
export const compareText = (
  actual: string,
  expected: MatcherTextValue,
  {
    ignoreCase = false,
    trim = true,
    containing = false,
    atStart = false,
    atEnd = false,
    atIndex,
    replace,
  }: ExpectWebdriverIO.StringOptions,
) => {
  if (typeof actual !== 'string') {
    return {
      value: actual,
      result: false,
    };
  }

  if (trim) {
    actual = actual.trim();
  }
  if (Array.isArray(replace)) {
    actual = replaceActual(replace, actual);
  }
  if (ignoreCase) {
    actual = actual.toLowerCase();
    if (typeof expected === 'string') {
      expected = expected.toLowerCase();
    } else if (isStringContainingMatcher(expected)) {
      const sampleLower = (expected.sample?.toString() ?? expected.toString()).toLowerCase();
      expected = (
        expected.toString() === 'StringContaining'
          ? expect.stringContaining(sampleLower)
          : expect.not.stringContaining(sampleLower)
      ) as MatcherPartial<string>;
    }
  }

  if (isAsymmeyricMatcher(expected)) {
    const result = expected.asymmetricMatch(actual);
    return {
      value: actual,
      result,
    };
  }

  if (expected instanceof RegExp) {
    return {
      value: actual,
      result: !!actual.match(expected),
    };
  }
  if (containing) {
    return {
      value: actual,
      result: actual.includes(expected),
    };
  }

  if (atStart) {
    return {
      value: actual,
      result: actual.startsWith(expected),
    };
  }

  if (atEnd) {
    return {
      value: actual,
      result: actual.endsWith(expected),
    };
  }

  if (atIndex) {
    return {
      value: actual,
      result: actual.substring(atIndex, actual.length).startsWith(expected),
    };
  }

  return {
    value: actual,
    result: actual === expected,
  };
};

const asymmetricMatcher =
  typeof Symbol === 'function' && Symbol.for ? Symbol.for('jest.asymmetricMatcher') : 0x13_57_a5;

export function isAsymmeyricMatcher(expected: unknown): expected is MatcherPartial<unknown> {
  if (expected === null || typeof expected !== 'object') return false;
  const obj = expected as Record<string, unknown>;
  return (
    '$$typeof' in obj &&
    obj.$$typeof === asymmetricMatcher &&
    typeof obj.asymmetricMatch === 'function'
  );
}

function isStringContainingMatcher(expected: unknown): expected is MatcherPartial<string> {
  return isAsymmeyricMatcher(expected) && ['StringContaining', 'StringNotContaining'].includes(expected.toString());
}

function replaceActual(
  replace: [string | RegExp, string | Function] | Array<[string | RegExp, string | Function]>,
  actual: string,
) {
  const hasMultipleReplacers = (replace as [string | RegExp, string | Function][]).every((r) => Array.isArray(r));
  const replacers = hasMultipleReplacers
    ? (replace as [string | RegExp, string | Function][])
    : [replace as [string | RegExp, string | Function]];

  if (replacers.some((r) => Array.isArray(r) && r.length !== 2)) {
    throw new Error('Replacers need to have a searchValue and a replaceValue');
  }

  for (const replacer of replacers) {
    const [searchValue, replaceValue] = replacer;
    actual = actual.replace(searchValue, replaceValue as string);
  }

  return actual;
}
