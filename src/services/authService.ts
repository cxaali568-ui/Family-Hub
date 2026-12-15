import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, cleanFirestoreData } from '../lib/firebase';
import { uploadFileResilient } from '../lib/storageHelper';
import { User, Role } from '../types';

class AuthService {
  /**
   * Translates Firebase error codes to user-friendly messages
   */
  private formatAuthError(error: any): string {
    const code = error?.code || '';
    switch (code) {
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/user-disabled':
        return 'This account has been disabled. Please contact support.';
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Unable to sign in. Please check your credentials.';
      case 'auth/email-already-in-use':
        return 'This email is already registered. Please sign in instead.';
      case 'auth/weak-password':
        return 'Password is too weak. Please use at least 8 characters.';
      case 'auth/network-request-failed':
        return 'Network error. Please check your internet connection.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      default:
        return error?.message || 'An unexpected authentication error occurred.';
    }
  }

  /**
   * Syncs public name-only directory (/userDirectory/{uid}) and exact-match lookup indexes
   * (/userLookupByEmail/{emailLower}, /userLookupByPhone/{digits}) so /users stays strictly private.
   */
  private async syncUserLookupRecords(
    userProfile: User,
    prevPhoneNormalized?: string
  ): Promise<void> {
    if (!userProfile?.id) return;
    if (auth.currentUser && auth.currentUser.uid !== userProfile.id) return;

    const displayName = (
      userProfile.name ||
      userProfile.fullName ||
      userProfile.email?.split('@')[0] ||
      'User'
    ).trim();
    const avatar = userProfile.avatar || userProfile.profileImage || '';
    const updatedAt = userProfile.updatedAt || new Date().toISOString();

    const tasks: Promise<void>[] = [];

    // 1. Minimal public directory (zero PII)
    tasks.push(
      setDoc(
        doc(db, 'userDirectory', userProfile.id),
        {
          id: userProfile.id,
          name: displayName,
          nameLower: displayName.toLowerCase(),
          avatar,
          updatedAt,
        },
        { merge: true }
      ).catch((err) => console.warn('Background userDirectory sync non-fatal:', err))
    );

    // 2. Exact email lookup (rules require auth.token.email.lower() == emailKey)
    const tokenEmailLower = (auth.currentUser?.email || '').trim().toLowerCase();
    const profileEmailLower = (userProfile.email || userProfile.emailLower || '').trim().toLowerCase();
    const emailKey = tokenEmailLower || profileEmailLower;
    if (emailKey && emailKey.includes('@') && !emailKey.includes('/')) {
      tasks.push(
        setDoc(
          doc(db, 'userLookupByEmail', emailKey),
          {
            uid: userProfile.id,
            displayName,
            avatar,
            updatedAt,
          },
          { merge: true }
        ).catch((err) => console.warn('Background userLookupByEmail sync non-fatal:', err))
      );
    }

    // 3. Exact phone lookup(s) (7-15 digits + optional 10-digit local tail)
    const normalizedPhone = (userProfile.phoneNormalized || userProfile.phone || '').replace(/\D/g, '');
    const newPhoneKeys = new Set<string>();
    if (/^[0-9]{7,15}$/.test(normalizedPhone)) {
      newPhoneKeys.add(normalizedPhone);
      if (normalizedPhone.length > 10) {
        const tail10 = normalizedPhone.slice(-10);
        if (/^[0-9]{10}$/.test(tail10)) {
          newPhoneKeys.add(tail10);
        }
      }
    }

    for (const phoneKey of newPhoneKeys) {
      tasks.push(
        setDoc(
          doc(db, 'userLookupByPhone', phoneKey),
          {
            uid: userProfile.id,
            displayName,
            avatar,
            updatedAt,
          },
          { merge: true }
        ).catch((err) => console.warn('Background userLookupByPhone sync non-fatal:', err))
      );
    }

    // Clean up old phone lookup keys if the user changed or cleared their phone number
    if (prevPhoneNormalized && prevPhoneNormalized !== normalizedPhone) {
      const oldKeys = new Set<string>();
      if (/^[0-9]{7,15}$/.test(prevPhoneNormalized)) {
        oldKeys.add(prevPhoneNormalized);
        if (prevPhoneNormalized.length > 10) {
          oldKeys.add(prevPhoneNormalized.slice(-10));
        }
      }
      for (const oldKey of oldKeys) {
        if (!newPhoneKeys.has(oldKey)) {
          tasks.push(
            deleteDoc(doc(db, 'userLookupByPhone', oldKey)).catch(() => {
              // Ignore cleanup errors if old doc absent or owned differently
            })
          );
        }
      }
    }

    await Promise.allSettled(tasks);
  }

  /**
   * Registers a new user with real Firebase Authentication and creates a user profile document in Firestore
   */
  async register(params: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    profileImage?: string;
  }): Promise<User> {
    try {
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        params.email.trim(),
        params.password
      );

      const fbUser = userCredential.user;

      // Update Firebase Auth profile
      await updateProfile(fbUser, {
        displayName: params.fullName.trim(),
        photoURL: params.profileImage || undefined,
      });

      const now = new Date().toISOString();

      // Create User Profile in Firestore: users/{userId}
      const normalizedPhone = params.phone ? params.phone.replace(/\D/g, '') : '';
      const rawEmail = fbUser.email || params.email.trim();
      const userProfile: User = cleanFirestoreData({
        id: fbUser.uid,
        name: params.fullName.trim(),
        fullName: params.fullName.trim(),
        email: rawEmail,
        emailLower: rawEmail.toLowerCase(),
        phone: params.phone?.trim() || undefined,
        phoneNormalized: normalizedPhone || undefined,
        profileImage: params.profileImage || undefined,
        avatar: params.profileImage || '',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
        status: 'online',
      }) as User;

      await setDoc(doc(db, 'users', fbUser.uid), userProfile);
      await this.syncUserLookupRecords(userProfile);

      return userProfile;
    } catch (error: any) {
      throw new Error(this.formatAuthError(error));
    }
  }

  /**
   * Signs in user with real Firebase Auth and updates lastLoginAt
   */
  async login(email: string, password: string): Promise<User> {
    try {
      const userCredential = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password
      );

      const fbUser = userCredential.user;
      const userDocRef = doc(db, 'users', fbUser.uid);
      const now = new Date().toISOString();

      let userProfile: User;
      try {
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
          const data = userSnap.data() as User;
          userProfile = {
            ...data,
            lastLoginAt: now,
            status: 'online',
          };
          // Best-effort background update: NEVER let an auxiliary lastLoginAt error abort login
          updateDoc(userDocRef, {
            lastLoginAt: now,
            status: 'online',
          }).catch((err) => console.warn("Background lastLoginAt update non-fatal:", err));
        } else {
          // Fallback create user document if absent
          userProfile = {
            id: fbUser.uid,
            name: fbUser.displayName || email.split('@')[0],
            fullName: fbUser.displayName || email.split('@')[0],
            email: fbUser.email || email,
            avatar: fbUser.photoURL || '',
            createdAt: now,
            updatedAt: now,
            lastLoginAt: now,
            status: 'online',
          };
          setDoc(userDocRef, userProfile).catch((err) => console.warn("Background user doc creation non-fatal:", err));
        }
      } catch (docErr) {
        console.warn("Could not fetch user profile from Firestore, falling back to Auth identity:", docErr);
        userProfile = {
          id: fbUser.uid,
          name: fbUser.displayName || email.split('@')[0],
          fullName: fbUser.displayName || email.split('@')[0],
          email: fbUser.email || email,
          avatar: fbUser.photoURL || '',
          createdAt: now,
          status: 'online',
        };
      }

      void this.syncUserLookupRecords(userProfile);

      return userProfile;
    } catch (error: any) {
      throw new Error(this.formatAuthError(error));
    }
  }

  /**
   * Signs out user and marks status as offline
   */
  async logout(): Promise<void> {
    try {
      const currentUser = auth.currentUser;
      if (currentUser) {
        const offlineIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const displayName = (
          currentUser.displayName ||
          currentUser.email?.split('@')[0] ||
          'User'
        ).trim();
        await Promise.allSettled([
          updateDoc(doc(db, 'users', currentUser.uid), {
            status: 'offline',
            updatedAt: new Date().toISOString(),
          }),
          setDoc(
            doc(db, 'userDirectory', currentUser.uid),
            {
              id: currentUser.uid,
              name: displayName,
              nameLower: displayName.toLowerCase(),
              avatar: currentUser.photoURL || '',
              updatedAt: offlineIso,
            },
            { merge: true }
          ),
        ]);
      }
    } catch {
      // Non-fatal
    }

    try {
      await signOut(auth);
    } catch (error: any) {
      throw new Error(this.formatAuthError(error));
    }
  }

  /**
   * Sends password reset email
   */
  async forgotPassword(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error: any) {
      throw new Error(this.formatAuthError(error));
    }
  }

  /**
   * Fetches user profile from Firestore
   */
  async getUserProfile(userId: string): Promise<User | null> {
    try {
      const snap = await getDoc(doc(db, 'users', userId));
      if (snap.exists()) {
        return snap.data() as User;
      }
      return null;
    } catch (err) {
      console.warn("Could not fetch user profile:", err);
      return null;
    }
  }

  /**
   * Uploads user avatar with deterministic timeout and fallback, updating Auth profile and Firestore doc
   */
  async uploadUserAvatar(
    userId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<string> {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `users/${userId}/avatar/${Date.now()}_${safeName}`;
    const res = await uploadFileResilient({
      storagePath,
      file,
      fileName: file.name,
      contentType: file.type || 'image/jpeg',
      onProgress,
    });

    await this.updateUserProfile(userId, {
      avatar: res.downloadUrl,
      profileImage: res.downloadUrl,
    });
    return res.downloadUrl;
  }

  /**
   * Updates user profile in Firebase Auth and Firestore document
   */
  async updateUserProfile(userId: string, updates: Partial<User>): Promise<User> {
    const normalizedPhone = typeof updates.phone === 'string' ? updates.phone.replace(/\D/g, '') : undefined;
    const cleanUpdates = cleanFirestoreData({
      ...updates,
      ...(typeof updates.email === 'string' ? { emailLower: updates.email.trim().toLowerCase() } : {}),
      ...(normalizedPhone !== undefined ? { phoneNormalized: normalizedPhone } : {}),
      updatedAt: new Date().toISOString(),
    });

    if (auth.currentUser && auth.currentUser.uid === userId) {
      const fbUpdates: { displayName?: string; photoURL?: string } = {};
      if (typeof updates.name === 'string' || typeof updates.fullName === 'string') {
        fbUpdates.displayName = (updates.name || updates.fullName) || 'User';
      }
      if ('avatar' in updates || 'profileImage' in updates) {
        // If empty string, clear photoURL in Firebase Auth
        fbUpdates.photoURL = (updates.avatar !== undefined ? updates.avatar : updates.profileImage) || '';
      }
      if (Object.keys(fbUpdates).length > 0) {
        try {
          await updateProfile(auth.currentUser, fbUpdates);
        } catch (e) {
          console.warn("Could not sync Firebase Auth profile:", e);
        }
      }
    }

    let prevPhoneNormalized: string | undefined;
    if (updates.phone !== undefined) {
      try {
        const existing = await this.getUserProfile(userId);
        prevPhoneNormalized = (existing?.phoneNormalized || existing?.phone || '').replace(/\D/g, '') || undefined;
      } catch {
        // Non-fatal
      }
    }

    const userRef = doc(db, 'users', userId);
    await setDoc(userRef, cleanUpdates, { merge: true });

    const updated = await this.getUserProfile(userId);
    const finalProfile = updated || ({ id: userId, ...cleanUpdates } as User);
    void this.syncUserLookupRecords(finalProfile, prevPhoneNormalized);
    return finalProfile;
  }

  /**
   * Subscribes to real-time Firebase Auth state changes
   */
  onAuthStateChanged(callback: (user: User | null, loading: boolean) => void): () => void {
    return onAuthStateChanged(auth, async (fbUser: FirebaseUser | null) => {
      if (!fbUser) {
        callback(null, false);
        return;
      }

      try {
        const userProfile = await this.getUserProfile(fbUser.uid);
        if (userProfile) {
          void this.syncUserLookupRecords(userProfile);
          callback(userProfile, false);
        } else {
          // Construct baseline profile if Firestore doc is indexing
          const baseline: User = {
            id: fbUser.uid,
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
            fullName: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
            email: fbUser.email || '',
            avatar: fbUser.photoURL || '',
            createdAt: new Date().toISOString(),
            status: 'online',
          };
          void this.syncUserLookupRecords(baseline);
          callback(baseline, false);
        }
      } catch (err) {
        console.error("Error loading user profile on auth state change:", err);
        callback(null, false);
      }
    });
  }
}

export const authService = new AuthService();
