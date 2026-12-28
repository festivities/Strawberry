package bridge

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Logins on disk, so a bridge restart does not sign players out. Each entry is sealed with a key made from the browser's
// own SB_SID cookie and filed under a hash of it, and the bridge keeps neither: the file alone opens nothing.
const saveEvery = 5 * time.Second

// savedLogin is what a restarted bridge needs. The account's uniqueCode and accessToken stay out: they only serve to
// sign in, and they outlive this login.
type savedLogin struct {
	AVAuth       string `json:"avAuth"`
	SessionKey   string `json:"sessionKey"`
	AID          string `json:"aid"`
	Mid          string `json:"mid"`
	AvatarUserID string `json:"avatarUserId"`
	Name         string `json:"name"`
}

type sealedLogin struct {
	Seen int64  `json:"seen"` // Unix seconds
	Box  []byte `json:"box"`  // nonce, then AES-256-GCM of savedLogin
}

func sessionFileName(id string) string {
	sum := sha256.Sum256([]byte("strawberry session name\x00" + id))
	return hex.EncodeToString(sum[:])
}

func sessionFileCipher(id string) cipher.AEAD {
	key := sha256.Sum256([]byte("strawberry session key\x00" + id))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		panic(err) // a 32-byte key is always valid
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	return gcm
}

func sealLogin(id string, l savedLogin) []byte {
	gcm := sessionFileCipher(id)
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		panic(err)
	}
	plain, _ := json.Marshal(l)
	return gcm.Seal(nonce, nonce, plain, []byte(sessionFileName(id)))
}

func openLogin(id string, box []byte) (l savedLogin, ok bool) {
	gcm := sessionFileCipher(id)
	if len(box) < gcm.NonceSize() {
		return l, false
	}
	plain, err := gcm.Open(nil, box[:gcm.NonceSize()], box[gcm.NonceSize():], []byte(sessionFileName(id)))
	return l, err == nil && json.Unmarshal(plain, &l) == nil && l.AVAuth != "" && l.SessionKey != ""
}

// LoadFile reads the logins of the last run and keeps the store saved to path from now on. A missing file is a first run.
func (st *SessionStore) LoadFile(path string) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.path = path
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, &st.sealed)
}

// restore brings back the login of a browser this process has not seen yet, or returns nil.
func (st *SessionStore) restore(id string) *BrowserSession {
	st.mu.Lock()
	defer st.mu.Unlock()
	if sess := st.sessions[id]; sess != nil {
		return sess // another request of this browser was faster
	}
	name := sessionFileName(id)
	saved, found := st.sealed[name]
	if !found {
		return nil
	}
	delete(st.sealed, name)
	l, ok := openLogin(id, saved.Box)
	if !ok || time.Since(time.Unix(saved.Seen, 0)) > sessionMaxAge {
		return nil
	}
	sess := &BrowserSession{
		ID: id, dirty: &st.dirty, lastSeen: time.Now(),
		avAuth: l.AVAuth, sessionKey: l.SessionKey, aid: l.AID, mid: l.Mid, avatarUserID: l.AvatarUserID, name: l.Name,
	}
	st.sessions[id] = sess
	return sess
}

// Save writes every live login, and those of browsers that have not come back yet. It does nothing without a file.
func (st *SessionStore) Save() error {
	if st.path == "" {
		return nil
	}
	st.saveMu.Lock()
	defer st.saveMu.Unlock()
	st.dirty.Store(false) // before reading: a change from here on asks for another save
	out := make(map[string]sealedLogin)
	oldest := time.Now().Add(-sessionMaxAge).Unix()
	st.mu.RLock()
	for name, saved := range st.sealed {
		if saved.Seen >= oldest {
			out[name] = saved
		}
	}
	live := make([]*BrowserSession, 0, len(st.sessions))
	for _, sess := range st.sessions {
		live = append(live, sess)
	}
	st.mu.RUnlock()
	for _, sess := range live {
		sess.mu.RLock()
		l := savedLogin{sess.avAuth, sess.sessionKey, sess.aid, sess.mid, sess.avatarUserID, sess.name}
		seen := sess.lastSeen.Unix()
		sess.mu.RUnlock()
		if l.AVAuth != "" && l.SessionKey != "" && seen >= oldest {
			out[sessionFileName(sess.ID)] = sealedLogin{Seen: seen, Box: sealLogin(sess.ID, l)}
		}
	}
	err := writeFileAtomic(st.path, out)
	if err != nil {
		st.dirty.Store(true)
	}
	return err
}

// writeFileAtomic replaces path in one step, so a crash leaves the old file or the new one. CreateTemp makes it readable
// by the bridge's user only.
func writeFileAtomic(path string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	_, err = tmp.Write(raw)
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	if err != nil {
		_ = os.Remove(tmp.Name())
	}
	return err
}
