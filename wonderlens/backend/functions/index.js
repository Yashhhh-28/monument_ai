const functions = require('firebase-functions');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

/**
 * Cloud Function: Triggered when a new user registers.
 * Creates their default profile in Firestore.
 */
exports.onUserCreated = functions.auth.user().onCreate(async (user) => {
  try {
    const userProfile = {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || 'WonderLens Explorer',
      photoURL: user.photoURL || null,
      role: 'user',
      xp: 0,
      level: 1,
      streak: 0,
      language: 'en',
      badges: [],
      exploredMonuments: [],
      downloadedPacks: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    await db.collection('users').doc(user.uid).set(userProfile);
    console.log(`✅ Created profile for new user: ${user.uid} (${user.email})`);
  } catch (error) {
    console.error(`❌ Failed to create user profile: ${error}`);
  }
});

/**
 * Cloud Function: Triggered when a user profile is deleted.
 * Cleans up associated data.
 */
exports.onUserDeleted = functions.auth.user().onDelete(async (user) => {
  try {
    await db.collection('users').doc(user.uid).delete();

    // Delete user's chat sessions
    const sessionsSnap = await db.collection('chatSessions')
      .where('userId', '==', user.uid)
      .get();

    const batch = db.batch();
    sessionsSnap.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();

    console.log(`✅ Cleaned up data for deleted user: ${user.uid}`);
  } catch (error) {
    console.error(`❌ Failed to clean up user data: ${error}`);
  }
});

/**
 * Scheduled Function: Rebuild leaderboard snapshot daily at midnight UTC.
 */
exports.rebuildLeaderboard = functions.pubsub
  .schedule('0 0 * * *')
  .timeZone('UTC')
  .onRun(async () => {
    try {
      const snapshot = await db.collection('users')
        .orderBy('xp', 'desc')
        .limit(100)
        .get();

      const leaderboard = snapshot.docs.map((doc, index) => ({
        rank: index + 1,
        userId: doc.id,
        displayName: doc.data().displayName,
        xp: doc.data().xp,
        level: doc.data().level,
        country: doc.data().country || 'Unknown',
      }));

      const today = new Date().toISOString().split('T')[0];
      await db.collection('leaderboard').doc(today).set({
        entries: leaderboard,
        generatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      console.log(`✅ Leaderboard rebuilt: ${leaderboard.length} entries`);
    } catch (error) {
      console.error('❌ Leaderboard rebuild failed:', error);
    }
  });

/**
 * Scheduled Function: Reset daily streaks for inactive users.
 */
exports.updateStreaks = functions.pubsub
  .schedule('5 0 * * *')
  .timeZone('UTC')
  .onRun(async () => {
    try {
      const yesterday = new Date(Date.now() - 86400000);
      const snapshot = await db.collection('users')
        .where('streak', '>', 0)
        .get();

      const batch = db.batch();
      let resetCount = 0;

      snapshot.docs.forEach(doc => {
        const lastActive = doc.data().lastActiveDate?.toDate();
        if (lastActive && lastActive < yesterday) {
          batch.update(doc.ref, { streak: 0 });
          resetCount++;
        }
      });

      await batch.commit();
      console.log(`✅ Reset streaks for ${resetCount} inactive users`);
    } catch (error) {
      console.error('❌ Streak reset failed:', error);
    }
  });
