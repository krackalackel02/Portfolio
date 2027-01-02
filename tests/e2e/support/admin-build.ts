/**
 * The admin page is off in the shipped site (features.admin), so the admin suite runs against a third build
 * made with TEST_ADMIN_ON=true TEST_CLERK_STUB=true (see playwright.config.ts). It swaps @clerk/clerk-js for clerk-stub.ts and
 * uses made-up values: nothing here is a real Clerk key or a real API.
 */
export const ADMIN_PORT = Number(process.env.PW_ADMIN_PORT ?? 4324);
export const ADMIN_HOST = process.env.PW_HOST ?? 'localhost';
export const ADMIN_BASE_URL = `http://${ADMIN_HOST}:${ADMIN_PORT}`;

/** The Clerk Frontend API host the fake publishable key points at. */
export const FAKE_CLERK_HOST = 'example-instance.clerk.accounts.dev';
/** `pk_test_` + base64("<host>$"), the shape of a real key. */
export const FAKE_PUBLISHABLE_KEY = `pk_test_${Buffer.from(`${FAKE_CLERK_HOST}$`).toString('base64')}`;
/** Never reached: admin.spec.ts answers it with page.route. */
export const FAKE_ADMIN_API = 'https://admin-api.example.test';

export const ADMIN_TEST_ENV = `TEST_ADMIN_ON=true TEST_CLERK_STUB=true PUBLIC_CLERK_PUBLISHABLE_KEY=${FAKE_PUBLISHABLE_KEY} PUBLIC_ADMIN_API=${FAKE_ADMIN_API}`;
