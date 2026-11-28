import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";

let environment;

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-inspirewithmusic",
    firestore: {
      rules: await readFile(
        new URL("../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
  });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "member-1"), {
      email: "member@example.com",
      name: "Member",
      role: "member",
      status: "active",
      membership_status: "website_user",
    });
    await setDoc(doc(db, "users", "website-1"), {
      email: "website@example.com",
      name: "Website User",
      role: "website_user",
      status: "active",
      membership_status: "website_user",
    });
    await setDoc(doc(db, "users", "official-1"), {
      email: "official@example.com",
      name: "Official",
      role: "member",
      status: "active",
      membership_status: "official_member",
    });
    await setDoc(doc(db, "users", "admin-1"), {
      email: "admin@example.com",
      name: "Admin",
      role: "volunteer_admin",
      status: "active",
      membership_status: "official_member",
    });
    await setDoc(doc(db, "users", "webmaster-1"), {
      email: "inspirewithmusic.org@gmail.com",
      name: "Webmaster",
      role: "webmaster",
      status: "active",
      membership_status: "official_member",
    });
    await setDoc(doc(db, "content", "home.hero_title"), {
      value: "Music in Action",
    });
    await setDoc(doc(db, "service_hours", "hour-existing"), {
      user_id: "member-1",
      event_id: null,
      status: "pending",
      minutes: 60,
      activity: "Workshop",
    });
    await setDoc(doc(db, "events", "event-existing"), {
      title: "Existing event",
      status: "open",
      audience: "all_users",
      capacity: 20,
      signup_count: 0,
      service_minutes: 120,
      starts_at_timestamp: Timestamp.fromDate(new Date("2030-01-01T00:00:00Z")),
      ends_at_timestamp: Timestamp.fromDate(new Date("2030-01-01T02:00:00Z")),
      ends_at: "2030-01-01T02:00:00.000Z",
    });
  });
});

after(async () => {
  await environment?.cleanup();
});

test("public content is readable but only a webmaster can edit it", async () => {
  const publicDb = environment.unauthenticatedContext().firestore();
  assert.equal(
    (
      await assertSucceeds(getDoc(doc(publicDb, "content", "home.hero_title")))
    ).data().value,
    "Music in Action",
  );
  const memberDb = environment
    .authenticatedContext("member-1", { email: "member@example.com" })
    .firestore();
  await assertFails(
    setDoc(doc(memberDb, "content", "home.hero_title"), { value: "Changed" }),
  );
  const webmasterDb = environment
    .authenticatedContext("webmaster-1", {
      email: "inspirewithmusic.org@gmail.com",
      email_verified: true,
    })
    .firestore();
  await assertSucceeds(
    setDoc(doc(webmasterDb, "content", "home.hero_title"), {
      value: "Published",
    }),
  );
});

test("member, volunteer admin, and webmaster capabilities are separated", async () => {
  const memberDb = environment
    .authenticatedContext("member-1", { email: "member@example.com" })
    .firestore();
  await assertSucceeds(
    setDoc(doc(memberDb, "service_hours", "hour-1"), {
      user_id: "member-1",
      event_id: null,
      status: "pending",
      minutes: 90,
    }),
  );
  await assertFails(
    setDoc(doc(memberDb, "events", "event-member"), { title: "Not allowed" }),
  );
  const adminDb = environment
    .authenticatedContext("admin-1", { email: "admin@example.com" })
    .firestore();
  await assertSucceeds(
    setDoc(doc(adminDb, "events", "event-admin"), {
      title: "Community Performance",
      status: "open",
      audience: "all_users",
      capacity: 20,
      signup_count: 0,
      starts_at_timestamp: Timestamp.fromDate(new Date("2031-01-01T00:00:00Z")),
      ends_at_timestamp: Timestamp.fromDate(new Date("2031-01-01T02:00:00Z")),
    }),
  );
  await assertSucceeds(getDoc(doc(adminDb, "service_hours", "hour-existing")));
  await assertSucceeds(
    setDoc(doc(adminDb, "events", "event-existing", "signups", "member-1"), {
      user_id: "member-1",
      member_name: "Member",
      attendance_status: "pending",
    }),
  );
  await assertSucceeds(
    setDoc(doc(adminDb, "service_hours", "event-existing_member-1"), {
      user_id: "member-1",
      event_id: "event-existing",
      source: "event_attendance",
      status: "verified",
      minutes: 120,
      activity: "Existing event",
    }),
  );
  await assertSucceeds(
    updateDoc(doc(adminDb, "events", "event-existing"), { status: "closed" }),
  );
  await assertFails(deleteDoc(doc(adminDb, "events", "event-existing")));
  await assertSucceeds(getDoc(doc(adminDb, "users", "member-1")));
  await assertFails(
    setDoc(doc(adminDb, "content", "about.mission"), { value: "Not allowed" }),
  );
  const webmasterDb = environment
    .authenticatedContext("webmaster-1", {
      email: "inspirewithmusic.org@gmail.com",
      email_verified: true,
    })
    .firestore();
  await assertSucceeds(
    updateDoc(doc(webmasterDb, "service_hours", "hour-existing"), {
      status: "verified",
      verified_by: "webmaster-1",
      verified_at: "now",
      updated_at: "now",
    }),
  );
  await assertSucceeds(
    updateDoc(doc(webmasterDb, "events", "event-existing"), {
      status: "closed",
    }),
  );
  await assertSucceeds(
    updateDoc(doc(webmasterDb, "users", "member-1"), {
      role: "volunteer_admin",
    }),
  );
  await assertFails(
    updateDoc(doc(webmasterDb, "users", "member-1"), { role: "webmaster" }),
  );
});

for (const provider of ["google.com", "password"]) {
  test(`a new ${provider} user can create a profile and read their dashboard`, async () => {
    const uid = `new-${provider}`;
    const email = `${uid}@example.com`;
    const db = environment.authenticatedContext(uid, {
      email,
      email_verified: provider === "google.com",
      firebase: { sign_in_provider: provider, identities: {} },
    }).firestore();
    const profileRef = doc(db, "users", uid);
    const profile = {
      email,
      name: "New User",
      role: "website_user",
      status: "active",
      membership_status: "website_user",
    };

    assert.equal((await assertSucceeds(getDoc(profileRef))).exists(), false);
    await assertFails(setDoc(profileRef, {
      ...profile,
      role: "webmaster",
      membership_status: "official_member",
    }));
    await assertSucceeds(setDoc(profileRef, profile));
    await assertSucceeds(getDocs(collection(db, "events")));
    await assertSucceeds(getDoc(doc(db, "events", "event-existing", "signups", uid)));
    const hours = await assertSucceeds(getDocs(query(
      collection(db, "service_hours"), where("user_id", "==", uid),
    )));
    assert.equal(hours.empty, true);
    await assertFails(getDoc(doc(db, "service_hours", "hour-existing")));
    await assertFails(getDoc(doc(db, "deleted_users", uid)));
  });
}

test("a removed user's private deletion record prevents profile recreation", async () => {
  const uid = "removed-user";
  const email = "removed@example.com";
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "deleted_users", uid), {
      deleted_by: "webmaster-1",
    });
  });
  const db = environment.authenticatedContext(uid, { email }).firestore();
  await assertFails(getDoc(doc(db, "deleted_users", uid)));
  await assertFails(setDoc(doc(db, "users", uid), {
    email,
    name: "Removed User",
    role: "website_user",
    status: "active",
    membership_status: "website_user",
  }));
});

test("only the verified organization email can bootstrap a webmaster", async () => {
  const verified = environment
    .authenticatedContext("bootstrap-ok", {
      email: "inspirewithmusic.org@gmail.com",
      email_verified: true,
    })
    .firestore();
  await assertSucceeds(
    setDoc(doc(verified, "users", "bootstrap-ok"), {
      email: "inspirewithmusic.org@gmail.com",
      name: "Organization Webmaster",
      role: "webmaster",
      status: "active",
      membership_status: "official_member",
    }),
  );
  await assertFails(
    updateDoc(doc(verified, "users", "bootstrap-ok"), { role: "member" }),
  );
  const unverified = environment
    .authenticatedContext("bootstrap-no", {
      email: "inspirewithmusic.org@gmail.com",
      email_verified: false,
    })
    .firestore();
  await assertFails(
    setDoc(doc(unverified, "users", "bootstrap-no"), {
      email: "inspirewithmusic.org@gmail.com",
      name: "Unverified",
      role: "webmaster",
      status: "active",
      membership_status: "official_member",
    }),
  );
});

test("the second verified webmaster can bootstrap or upgrade an existing profile", async () => {
  const email = "futago41@gmail.com";
  const profile = { email, name: "Webmaster", role: "website_user", status: "active", membership_status: "website_user" };
  const verified = environment.authenticatedContext("second-webmaster", { email, email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(verified, "users", "second-webmaster"), { ...profile, role: "webmaster", membership_status: "official_member" }));
  await assertSucceeds(setDoc(doc(verified, "content", "second-webmaster-test"), { value: "allowed" }));
  await assertFails(updateDoc(doc(verified, "users", "second-webmaster"), { role: "member" }));
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "existing-second"), profile);
  });
  const existing = environment.authenticatedContext("existing-second", { email, email_verified: true }).firestore();
  await assertFails(updateDoc(doc(existing, "users", "existing-second"), { role: "webmaster", membership_status: "official_member", name: "changed" }));
  await assertSucceeds(updateDoc(doc(existing, "users", "existing-second"), { role: "webmaster", membership_status: "official_member" }));
  await assertSucceeds(setDoc(doc(existing, "content", "existing-second-test"), { value: "allowed" }));
  const unverified = environment.authenticatedContext("unverified-second", { email, email_verified: false }).firestore();
  await assertFails(setDoc(doc(unverified, "users", "unverified-second"), { ...profile, role: "webmaster", membership_status: "official_member" }));
  const formerEmail = "webmasterfutago41@gmail.com";
  const former = environment.authenticatedContext("former-second", { email: formerEmail, email_verified: true }).firestore();
  await assertFails(setDoc(doc(former, "users", "former-second"), { ...profile, email: formerEmail, role: "webmaster", membership_status: "official_member" }));
});

test("website users cannot create stories, while approved members can", async () => {
  const websiteUserDb = environment
    .authenticatedContext("website-1", { email: "website@example.com" })
    .firestore();
  await assertFails(
    setDoc(doc(websiteUserDb, "stories", "website-story"), {
      author_id: "website-1",
      status: "submitted",
      title: "No access",
    }),
  );
  const memberDb = environment
    .authenticatedContext("official-1", { email: "official@example.com" })
    .firestore();
  await assertSucceeds(
    setDoc(doc(memberDb, "stories", "member-story"), {
      author_id: "official-1",
      status: "submitted",
      title: "A story",
    }),
  );
});
