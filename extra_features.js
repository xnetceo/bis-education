// BIS STAFF Extra Features - Telegram Style Chat Enhancements
(function() {
  'use strict';

  function showToast(text) {
    var t = document.getElementById('_bissToast');
    if (!t) {
      t = document.createElement('div');
      t.id = '_bissToast';
      t.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(30,30,30,0.92);color:#FFFFFF;padding:8px 18px;border-radius:20px;font-size:13.5px;font-weight:600;z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,0.4);border:1px solid rgba(255,255,255,0.1);transition:opacity 0.25s,transform 0.25s;pointer-events:none;opacity:0;';
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.style.opacity = '1';
    t.style.transform = 'translateX(-50%) translateY(0)';
    setTimeout(function() {
      t.style.opacity = '0';
      t.style.transform = 'translateX(-50%) translateY(10px)';
    }, 2000);
  }

  function initExtraFeatures() {

    // 1. CHAT BUBBLE WHITE-SPACE FIX
    var stream = document.getElementById('chatMessagesStream');
    function patchBubbles() {
      document.querySelectorAll('.chat-bubble-card:not([data-ws])').forEach(function(card) {
        card.style.whiteSpace = 'normal';
        card.dataset.ws = '1';
        card.querySelectorAll('span').forEach(function(s) {
          if (!s.classList.contains('bubble-meta-float') && !s.classList.contains('bubble-sender-name')) {
            s.classList.add('chat-msg-text');
          }
        });
      });
    }
    if (stream) {
      new MutationObserver(patchBubbles).observe(stream, {childList:true, subtree:true});
      patchBubbles();
    }

    // 2. EXPANDED COMPOSER
    var textarea = document.getElementById('chatMessageInput');
    var expandBtn = document.getElementById('btnExpandComposerMode');
    var collapseBtn = document.getElementById('btnCollapseComposerMode');
    var topBar = document.querySelector('.composer-expanded-topbar');
    var bottomBar = document.getElementById('composerExpandedBottomBar');
    var mainCapsule = document.querySelector('.composer-main-capsule');
    var expandCornerBtn = document.querySelector('.composer-expand-corner-btn');
    var composerExpanded = false;

    function setExpanded(exp) {
      composerExpanded = exp;
      if (topBar) topBar.classList.toggle('visible', exp);
      if (bottomBar) bottomBar.classList.toggle('visible', exp);
      if (mainCapsule) mainCapsule.classList.toggle('expanded-mode', exp);
      if (textarea) {
        textarea.style.maxHeight = exp ? '220px' : '120px';
        textarea.style.minHeight = exp ? '100px' : '28px';
        if (exp) textarea.focus();
      }
    }

    function checkExpandBtn() {
      if (!textarea || !expandCornerBtn) return;
      var lh = parseFloat(getComputedStyle(textarea).lineHeight) || 20;
      var lines = textarea.scrollHeight / lh;
      expandCornerBtn.classList.toggle('show', lines >= 3 && !composerExpanded);
    }

    if (textarea) {
      textarea.addEventListener('input', checkExpandBtn);
      textarea.addEventListener('keydown', function() { setTimeout(checkExpandBtn, 10); });
    }
    if (expandBtn) expandBtn.addEventListener('click', function() { setExpanded(true); });
    if (expandCornerBtn) expandCornerBtn.addEventListener('click', function() { setExpanded(true); });
    if (collapseBtn) collapseBtn.addEventListener('click', function() { setExpanded(false); });

    // 3. FAYL YUKLASH (ATTACHMENT)
    function openFile() {
      var fi = document.getElementById('_bissFile');
      if (!fi) {
        fi = document.createElement('input');
        fi.type = 'file'; fi.id = '_bissFile';
        fi.accept = 'image/*,application/pdf,.doc,.docx';
        fi.style.display = 'none';
        document.body.appendChild(fi);
      }
      fi.value = '';
      fi.click();
      fi.onchange = function() {
        var f2 = fi.files && fi.files[0];
        if (f2) sendFile(f2);
      };
    }

    function sendFile(file) {
      var tNow = new Date().toLocaleTimeString('uz-Latn-UZ', {hour:'2-digit', minute:'2-digit'});
      var aid = window._bissState ? window._bissState.activeChatId : null;
      if (!aid || !window.GROUP_CHAT_HISTORY) return;
      if (!window.GROUP_CHAT_HISTORY[aid]) window.GROUP_CHAT_HISTORY[aid] = [];
      var sz = (file.size / 1048576).toFixed(1) + ' MB';
      if (file.type.startsWith('image/')) {
        var reader = new FileReader();
        reader.onload = function(ev) {
          window.GROUP_CHAT_HISTORY[aid].push({
            sender: (window._bissState && window._bissState.teacherName) || 'Ustoz',
            mine: true, date: 'Bugun', time: tNow,
            isPhoto: true, photoSrc: ev.target.result, text: '[Rasm]'
          });
          if (window._bissRenderMessages) window._bissRenderMessages();
        };
        reader.readAsDataURL(file);
      } else {
        var ext = (file.name.split('.').pop() || 'DOC').toUpperCase();
        window.GROUP_CHAT_HISTORY[aid].push({
          sender: (window._bissState && window._bissState.teacherName) || 'Ustoz',
          mine: true, date: 'Bugun', time: tNow,
          isDoc: true, docName: file.name, docSize: sz, docExt: ext, text: '[Hujjat]'
        });
        if (window._bissRenderMessages) window._bissRenderMessages();
      }
    }

    // 3. FAYL VA RASMLAR POPUP MENYUSI (STRICT 2 OPTIONS: FOTO/VIDEO VA HUJJAT)
    var aM = document.getElementById('btnAttachMediaChat');
    var attachPopup = document.getElementById('chatAttachPopupMenu');
    var attachDismissTimer = null;

    if (aM && attachPopup) {
      // Faqat tugma bosilganda ochiladi (Hoverda ochilmaydi)
      aM.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var emojiPopup = document.getElementById('chatEmojiPopupMenu');
        if (emojiPopup) emojiPopup.classList.remove('open');
        attachPopup.classList.toggle('open');
      });

      // Sichqoncha menyudan chiqqanda avto-yopilish (defensive margin timer)
      attachPopup.addEventListener('mouseenter', function() {
        if (attachDismissTimer) {
          clearTimeout(attachDismissTimer);
          attachDismissTimer = null;
        }
      });
      attachPopup.addEventListener('mouseleave', function() {
        attachDismissTimer = setTimeout(function() {
          attachPopup.classList.remove('open');
        }, 450);
      });
    }

    var btnPhotoVid = document.getElementById('btnAttachPhotoOrVideo');
    if (btnPhotoVid) {
      btnPhotoVid.addEventListener('click', function(ev) {
        ev.stopPropagation();
        if (attachPopup) attachPopup.classList.remove('open');
        var mediaInp = document.getElementById('chatShareMediaInput');
        if (mediaInp) mediaInp.click();
      });
    }

    var btnDocFile = document.getElementById('btnAttachDocumentFile');
    if (btnDocFile) {
      btnDocFile.addEventListener('click', function(ev) {
        ev.stopPropagation();
        if (attachPopup) attachPopup.classList.remove('open');
        var docInp = document.getElementById('chatShareDocInput');
        if (docInp) docInp.click();
      });
    }

    // Tashqariga bosilganda popoverni darhol yopish
    document.addEventListener('click', function(ev) {
      if (attachPopup && attachPopup.classList.contains('open')) {
        if (!ev.target.closest('#chatAttachPopupMenu') && !ev.target.closest('#btnAttachMediaChat')) {
          attachPopup.classList.remove('open');
        }
      }
    });

    // 3.1 INTERAKTIV EMOJI & STICKER PICKER OVERLAY
    var btnEmoji = document.getElementById('btnComposerEmoji');
    var emojiPopup = document.getElementById('chatEmojiPopupMenu');
    var emojiTabs = document.getElementById('emojiCategoryTabs');
    var emojiGrid = document.getElementById('emojiGridContainer');

    var EMOJI_SETS = {
      popular: ['🔥', '❤️', '👍', '😂', '🥰', '🎉', '👏', '💯', '✨', '🙏', '😊', '🚀', '💡', '⚡', '🤩', '😍', '👌', '🤝'],
      smileys: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🥹', '☺️', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🫡', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓'],
      gestures: ['👍', '👎', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚', '🖐️', '🖖', '👋', '💪', '✍️', '🤳'],
      hearts: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '💯', '✨', '⭐', '🌟', '💥', '💫', '💤', '🔥']
    };

    function renderEmojiGrid(category) {
      if (!emojiGrid) return;
      var list = EMOJI_SETS[category] || EMOJI_SETS.popular;
      emojiGrid.innerHTML = list.map(function(em) {
        return '<button type="button" class="tg-emoji-item-btn" data-emoji="' + em + '">' + em + '</button>';
      }).join('');

      emojiGrid.querySelectorAll('.tg-emoji-item-btn').forEach(function(b) {
        b.addEventListener('click', function(ev) {
          ev.stopPropagation();
          var emojiChar = b.dataset.emoji;
          var inp = document.getElementById('chatMessageInput');
          if (inp) {
            var start = inp.selectionStart || inp.value.length;
            var end = inp.selectionEnd || inp.value.length;
            inp.value = inp.value.substring(0, start) + emojiChar + inp.value.substring(end);
            inp.selectionStart = inp.selectionEnd = start + emojiChar.length;
            inp.focus();
            if (window._bissSyncSendOrMicIcon) window._bissSyncSendOrMicIcon();
          }
        });
      });
    }

    if (btnEmoji && emojiPopup) {
      renderEmojiGrid('popular');

      btnEmoji.addEventListener('click', function(ev) {
        ev.stopPropagation();
        if (attachPopup) attachPopup.classList.remove('open');
        emojiPopup.classList.toggle('open');
      });

      if (emojiTabs) {
        emojiTabs.querySelectorAll('.tg-emoji-cat-btn').forEach(function(tBtn) {
          tBtn.addEventListener('click', function(ev) {
            ev.stopPropagation();
            emojiTabs.querySelectorAll('.tg-emoji-cat-btn').forEach(function(x) { x.classList.remove('active'); });
            tBtn.classList.add('active');
            renderEmojiGrid(tBtn.dataset.cat);
          });
        });
      }

      document.addEventListener('click', function(ev) {
        if (emojiPopup.classList.contains('open')) {
          if (!ev.target.closest('#chatEmojiPopupMenu') && !ev.target.closest('#btnComposerEmoji')) {
            emojiPopup.classList.remove('open');
          }
        }
      });
    }

    // 4. PINNED BANNER CLOSE BUTTON (UNPIN)
    var unpinBtn = document.getElementById('btnUnpinBannerMsg');
    var pinnedBanner = document.getElementById('chatPinnedMessageBanner');
    if (unpinBtn) {
      unpinBtn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        if (pinnedBanner) pinnedBanner.style.display = 'none';
        showToast("Xabar qadashdan olib tashlandi");
      });
    }

    // ============================================================
    // TELEGRAM REACTION & CONTEXT MENU 6 ACTIONS
    // ============================================================
    var ctxMenu = document.getElementById('chatMsgContextMenu');
    var ctxCloseTimer = null;

    function closeContextMenu() {
      if (ctxMenu) ctxMenu.classList.remove('open');
      document.querySelectorAll('.chat-msg-row.ctx-highlighted').forEach(function(r) {
        r.classList.remove('ctx-highlighted');
      });
    }

    // Hover Buffer (sichqoncha menyudan chiqqanda 400ms buffer)
    if (ctxMenu) {
      ctxMenu.addEventListener('mouseenter', function() {
        if (ctxCloseTimer) {
          clearTimeout(ctxCloseTimer);
          ctxCloseTimer = null;
        }
      });
      ctxMenu.addEventListener('mouseleave', function() {
        ctxCloseTimer = setTimeout(closeContextMenu, 400);
      });
    }

    function getContextMsg() {
      var aid = window._bissState ? window._bissState.activeChatId : null;
      var idx = (window._bissState && window._bissState.contextMsgIndex !== undefined && window._bissState.contextMsgIndex !== null)
        ? window._bissState.contextMsgIndex : window._bissContextMsgIndex;
      if (!aid || idx === null || idx === undefined || !window.GROUP_CHAT_HISTORY) return null;
      var list = window.GROUP_CHAT_HISTORY[aid] || [];
      return { msg: list[idx], idx: idx, list: list, aid: aid };
    }

    // --- REAKSIYALAR (7 ta emoji) ---
    document.querySelectorAll('.tg-react-quick-btn').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var emoji = btn.dataset.react;
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;

        // Toggle: agar xuddi shu emoji bo'lsa -> olib tashlaymiz
        if (ctx.msg.reaction && ctx.msg.reaction.emoji === emoji && ctx.msg.reaction.isMine) {
          delete ctx.msg.reaction;
          showToast("Reaksiya olib tashlandi");
        } else {
          // Aks holda yangi reaksiya qo'yamiz
          var uName = (window._bissState && window._bissState.teacherName) || 'Ustoz';
          var uAv = (window._bissState && window._bissState.teacherAvatar) || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160';
          ctx.msg.reaction = {
            emoji: emoji,
            user: uName,
            avatar: uAv,
            isMine: true
          };
          showToast(emoji + " reaksiyasi qo'yildi");
        }

        closeContextMenu();
        if (window._bissRenderMessages) window._bissRenderMessages();
      });
    });

    // Xabar tagidagi reaksiya badge bosilganda toggle (o'zi qo'ygan bo'lsa o'chirish, bo'lmasa o'zining reaksiyasini qo'shish)
    document.addEventListener('click', function(ev) {
      var pill = ev.target.closest('.chat-msg-reaction-pill');
      if (!pill) return;
      ev.stopPropagation();
      var midx = Number(pill.dataset.midx);
      var aid = window._bissState ? window._bissState.activeChatId : null;
      if (!aid || isNaN(midx) || !window.GROUP_CHAT_HISTORY) return;
      var list = window.GROUP_CHAT_HISTORY[aid] || [];
      var msg = list[midx];
      if (!msg || !msg.reaction) return;

      var uName = (window._bissState && window._bissState.teacherName) || 'Ustoz';
      var uAv = (window._bissState && window._bissState.teacherAvatar) || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160';

      // Faqat o'zi muallif bo'lgan reaksiyani olib tashlay oladi
      if (msg.reaction.isMine) {
        delete msg.reaction;
        showToast("Reaksiya olib tashlandi");
      } else {
        // Aks holda joriy foydalanuvchining reaksiyasini faollashtiradi (toggle on)
        msg.reaction = {
          emoji: msg.reaction.emoji,
          user: uName,
          avatar: uAv,
          isMine: true
        };
        showToast(msg.reaction.emoji + " reaksiyasi faollashtirildi");
      }
      if (window._bissRenderMessages) window._bissRenderMessages();
    });

    // --- 1. JAVOB BERISH (REPLY) ---
    document.querySelectorAll('#chatMsgContextMenu [data-ctx="reply"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;

        window._bissReplyTarget = {
          sender: ctx.msg.sender,
          text: ctx.msg.text || (ctx.msg.isVoice ? 'Ovozli xabar' : (ctx.msg.isPhoto ? 'Rasm' : 'Fayl'))
        };

        var banner = document.getElementById('chatComposeStateBanner');
        var bTitle = document.getElementById('composeStateTitle');
        var bPrev = document.getElementById('composeStatePreview');
        if (banner && bTitle && bPrev) {
          bTitle.textContent = "Javob berilmoqda: " + ctx.msg.sender;
          bPrev.textContent = window._bissReplyTarget.text;
          banner.style.display = 'flex';
        }

        var input = document.getElementById('chatMessageInput');
        if (input) input.focus();

        closeContextMenu();
      });
    });

    // Javob berishni bekor qilish tugmasi (✕)
    var btnCancelReply = document.getElementById('btnCancelComposeState');
    if (btnCancelReply) {
      btnCancelReply.addEventListener('click', function() {
        window._bissReplyTarget = null;
        var banner = document.getElementById('chatComposeStateBanner');
        if (banner) banner.style.display = 'none';
      });
    }

    // --- 2. NUSXA OLISH (COPY) ---
    document.querySelectorAll('#chatMsgContextMenu [data-ctx="copy"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;
        var txt = ctx.msg.text || '';
        if (txt && navigator.clipboard) {
          navigator.clipboard.writeText(txt).then(function() {
            showToast("Xabar nusxalandi");
          });
        } else {
          showToast("Matn topilmadi");
        }
        closeContextMenu();
      });
    });

    // --- 3. QADASH (PIN) - 5-rasmdagi modal ---
    var pinModal = document.getElementById('tgPinDialogBackdrop');
    var btnPinCancel = document.getElementById('btnTgPinCancel');
    var btnPinSubmit = document.getElementById('btnTgPinSubmit');
    var pinCheckLabel = document.getElementById('tgPinCheckLabel');
    var pinnedPendingMsg = null;

    document.querySelectorAll('#chatMsgContextMenu [data-ctx="pin"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;
        pinnedPendingMsg = ctx.msg;

        closeContextMenu();

        if (pinModal) {
          var titleEl = document.getElementById('activeChatTitle');
          var chatName = titleEl ? titleEl.textContent.trim() : 'suhbatdosh';
          if (pinCheckLabel) {
            pinCheckLabel.textContent = "Ushbu xabar " + chatName + " uchun ham ko'rinsinmi?";
          }
          pinModal.style.display = 'flex';
        }
      });
    });

    if (btnPinCancel) {
      btnPinCancel.addEventListener('click', function() {
        if (pinModal) pinModal.style.display = 'none';
        pinnedPendingMsg = null;
      });
    }

    if (btnPinSubmit) {
      btnPinSubmit.addEventListener('click', function() {
        if (pinnedPendingMsg) {
          var txt = pinnedPendingMsg.text || (pinnedPendingMsg.isVoice ? 'Ovozli xabar' : (pinnedPendingMsg.isPhoto ? 'Rasm' : 'Fayl'));
          var bt = document.getElementById('chatPinnedBannerText');
          if (bt) bt.textContent = txt;
          if (pinnedBanner) {
            pinnedBanner.style.display = 'flex';
            pinnedBanner.classList.remove('hidden');
          }
          showToast("Xabar muvaffaqiyatli qadandi!");
        }
        if (pinModal) pinModal.style.display = 'none';
        pinnedPendingMsg = null;
      });
    }

    // --- 4. BOSHQAGA YUBORISH (FORWARD) — TELEGRAM USLUBIDAGI DINAMIK MODAL ---
    var _forwardTargetMsg = null;
    var _forwardActiveTab = 'all';

    function getForwardDestinations() {
      var groups = [
        { id: 'ENG-512', name: 'ENG-512 (Pre-Intermediate)', sub: '14:00 – 15:30 • 16 ta o\'quvchi', type: 'groups' },
        { id: 'IELTS-104', name: 'IELTS-104 (Academic)', sub: '17:00 – 18:30 • 15 ta o\'quvchi', type: 'groups' },
        { id: 'ENG-253', name: 'ENG-253 (Pre-Intermediate)', sub: '09:00 – 10:30 • 14 ta o\'quvchi', type: 'groups' },
        { id: 'GEN-104', name: 'GEN-104 (O\'rindosh)', sub: '18:30 – 20:00 • 11 ta o\'quvchi', type: 'groups' },
        { id: 'KIDS-105', name: 'KIDS-105 (Kids English)', sub: '16:00 – 17:00 • 14 ta o\'quvchi', type: 'groups' },
        { id: 'ENG-754', name: 'ENG-754 (Intermediate)', sub: '15:30 – 17:00 • 14 ta o\'quvchi', type: 'groups' },
        { id: 'GEN-210', name: 'GEN-210 (Elementary)', sub: '10:30 – 12:00 • 14 ta o\'quvchi', type: 'groups' }
      ];

      var shaxsiy = [
        { id: 'saved', name: 'Saqlangan xabarlar', sub: 'Shaxsiy arxiv (O\'zingizga)', type: 'shaxsiy', isSaved: true },
        { id: 'STF-1', name: 'Malika Ahmedova', sub: 'Yordamchi Ustoz (Support)', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100' },
        { id: 'STF-2', name: 'Sardorbek Nurmatov', sub: 'O\'quv bo\'limi Bosh Admini', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100' },
        { id: 'STF-3', name: 'Dilnoza Karimova', sub: 'Qabulxona Admini', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100' },
        { id: 'S-10024', name: 'Aliyev Sardor', sub: 'O\'quvchi • ENG-512', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100' },
        { id: 'S-1042', name: 'Baxtiyorov Sardor', sub: 'O\'quvchi • ENG-512', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100' },
        { id: 'S-1094', name: 'Aziza Mahmudova', sub: 'O\'quvchi • ENG-253', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100' },
        { id: 'S-1115', name: 'Diyorbek Nurmatov', sub: 'O\'quvchi • IELTS-104', type: 'shaxsiy', avatar: 'https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?w=100' }
      ];

      return groups.concat(shaxsiy);
    }

    function renderForwardListItems(query) {
      var listEl = document.getElementById('forwardContactsList');
      if (!listEl) return;
      var items = getForwardDestinations();
      var q = (query || '').toLowerCase().trim();

      var filtered = items.filter(function(it) {
        if (_forwardActiveTab === 'groups' && it.type !== 'groups') return false;
        if (_forwardActiveTab === 'shaxsiy' && it.type !== 'shaxsiy') return false;
        if (q && it.name.toLowerCase().indexOf(q) === -1 && it.sub.toLowerCase().indexOf(q) === -1) return false;
        return true;
      });

      if (!filtered.length) {
        listEl.innerHTML = '<div style="padding:24px;text-align:center;color:#94A3B8;font-size:13px;">Mos keluvchi chat topilmadi</div>';
        return;
      }

      listEl.innerHTML = filtered.map(function(it) {
        var avHtml = '';
        if (it.isSaved) {
          avHtml = '<div class="tg-forward-item-avatar" style="background:linear-gradient(135deg,#6366F1,#8774E1);"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#FFFFFF" stroke-width="2.2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></div>';
        } else if (it.avatar) {
          avHtml = '<div class="tg-forward-item-avatar"><img src="' + it.avatar + '" alt="' + it.name + '"></div>';
        } else {
          var initials = it.name.slice(0, 2).toUpperCase();
          avHtml = '<div class="tg-forward-item-avatar"><span>' + initials + '</span></div>';
        }

        return '<div class="tg-forward-item" data-dest-id="' + it.id + '" data-dest-name="' + it.name + '">' +
          avHtml +
          '<div class="tg-forward-item-info">' +
            '<div class="tg-forward-item-name">' + it.name + '</div>' +
            '<div class="tg-forward-item-sub">' + it.sub + '</div>' +
          '</div>' +
        '</div>';
      }).join('');

      // Bir bosishda (Instant Forwarding) to'g'ridan-to'g'ri yuborish
      listEl.querySelectorAll('.tg-forward-item').forEach(function(row) {
        row.addEventListener('click', function() {
          var destId = row.dataset.destId;
          var destName = row.dataset.destName;
          executeForwardPayload(destId, destName);
        });
      });
    }

    function executeForwardPayload(targetId, targetName) {
      if (!_forwardTargetMsg || !window.GROUP_CHAT_HISTORY) {
        closeForwardModal();
        return;
      }
      var realTarget = (targetId === 'saved') ? (window._bissState && window._bissState.activeChatId) || 'ENG-512' : targetId;
      if (!window.GROUP_CHAT_HISTORY[realTarget]) window.GROUP_CHAT_HISTORY[realTarget] = [];

      var tNow = new Date().toLocaleTimeString('uz-Latn-UZ', { hour: '2-digit', minute: '2-digit' });
      var fwdPayload = {
        sender: (window._bissState && window._bissState.teacherName) || 'Ustoz',
        mine: true,
        date: 'Bugun',
        time: tNow,
        text: "[Yo'naltirildi: " + _forwardTargetMsg.sender + " dan]\n" + (_forwardTargetMsg.text || 'Media xabar')
      };

      if (_forwardTargetMsg.isPhoto) {
        fwdPayload.isPhoto = true;
        fwdPayload.photoSrc = _forwardTargetMsg.photoSrc;
      } else if (_forwardTargetMsg.isDoc) {
        fwdPayload.isDoc = true;
        fwdPayload.docName = _forwardTargetMsg.docName;
        fwdPayload.docSize = _forwardTargetMsg.docSize;
        fwdPayload.docExt = _forwardTargetMsg.docExt;
      }

      window.GROUP_CHAT_HISTORY[realTarget].push(fwdPayload);

      closeForwardModal();
      showToast("Xabar «" + targetName + "» ga yo'naltirildi!");
      if (window._bissRenderMessages) window._bissRenderMessages();
    }

    function openForwardModal(msg) {
      _forwardTargetMsg = msg;
      _forwardActiveTab = 'all';
      var modal = document.getElementById('tgForwardModalBackdrop');
      if (modal) {
        modal.style.display = 'flex';
        renderForwardListItems('');
        var search = document.getElementById('forwardSearchInput');
        if (search) {
          search.value = '';
          search.focus();
        }
        var tabs = document.querySelectorAll('#forwardTabsBar .tg-forward-tab');
        tabs.forEach(function(tb) { tb.classList.toggle('active', tb.dataset.ftab === 'all'); });
      }
    }

    function closeForwardModal() {
      var modal = document.getElementById('tgForwardModalBackdrop');
      if (modal) modal.style.display = 'none';
      _forwardTargetMsg = null;
    }

    // Modalni yopish amallari: "X" tugmasi, backdrop yoki Escape
    document.addEventListener('click', function(ev) {
      var closeBtn = ev.target.closest('#btnCloseForwardModal');
      if (closeBtn) {
        closeForwardModal();
        return;
      }
      var backdrop = ev.target.closest('#tgForwardModalBackdrop');
      if (backdrop && !ev.target.closest('.tg-forward-modal-card')) {
        closeForwardModal();
      }
    });

    var savedLink = document.getElementById('forwardSavedMessagesLink');
    if (savedLink) {
      savedLink.addEventListener('click', function() {
        executeForwardPayload('saved', 'Saqlangan xabarlar');
      });
    }

    var fwdSearch = document.getElementById('forwardSearchInput');
    if (fwdSearch) {
      fwdSearch.addEventListener('input', function() {
        renderForwardListItems(fwdSearch.value);
      });
    }

    document.querySelectorAll('#forwardTabsBar .tg-forward-tab').forEach(function(tab) {
      tab.addEventListener('click', function() {
        _forwardActiveTab = tab.dataset.ftab;
        document.querySelectorAll('#forwardTabsBar .tg-forward-tab').forEach(function(t) {
          t.classList.toggle('active', t === tab);
        });
        var inp = document.getElementById('forwardSearchInput');
        renderForwardListItems(inp ? inp.value : '');
      });
    });

    window._bissOpenForwardModal = openForwardModal;

    document.querySelectorAll('#chatMsgContextMenu [data-ctx="forward"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;
        closeContextMenu();
        openForwardModal(ctx.msg);
      });
    });

    // --- 5. TANLASH (SELECT) ---
    document.querySelectorAll('#chatMsgContextMenu [data-ctx="select"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx) return;
        if (window._bissState) {
          window._bissState.chatSelectMode = true;
          window._bissState.selectedMsgIndices = [ctx.idx];
        }
        closeContextMenu();
        if (window._bissRenderMessages) window._bissRenderMessages();
        var selBar = document.getElementById('chatSelectActionBar');
        if (selBar) selBar.style.display = 'flex';
        showToast("Tanlash rejimi yoqildi");
      });
    });

    // --- 6. O'CHIRISH (DELETE) ---
    var delModal = document.getElementById('tgConfirmDialogBackdrop');
    var btnDelCancel = document.getElementById('btnTgConfirmCancel');
    var btnDelSubmit = document.getElementById('btnTgConfirmSubmit');
    var delPendingIdx = null;

    document.querySelectorAll('#chatMsgContextMenu [data-ctx="delete"]').forEach(function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var ctx = getContextMsg();
        if (!ctx || !ctx.msg) return;
        delPendingIdx = ctx.idx;
        closeContextMenu();

        if (delModal) {
          var t = document.getElementById('tgConfirmTitle');
          var d = document.getElementById('tgConfirmDesc');
          var c = document.getElementById('tgConfirmCheckLabel');
          if (t) t.textContent = "Xabarni o'chirish";
          if (d) d.textContent = "Ushbu xabarni haqiqatan ham o'chirmoqchimisiz?";
          if (c) c.textContent = "Barcha uchun ham o'chirilsin";
          delModal.style.display = 'flex';
        }
      });
    });

    if (btnDelCancel) {
      btnDelCancel.addEventListener('click', function() {
        if (delModal) delModal.style.display = 'none';
        delPendingIdx = null;
      });
    }

    if (btnDelSubmit) {
      btnDelSubmit.addEventListener('click', function() {
        var aid = window._bissState ? window._bissState.activeChatId : null;
        if (aid && delPendingIdx !== null && window.GROUP_CHAT_HISTORY && window.GROUP_CHAT_HISTORY[aid]) {
          window.GROUP_CHAT_HISTORY[aid].splice(delPendingIdx, 1);
          showToast("Xabar o'chirildi");
          if (window._bissRenderMessages) window._bissRenderMessages();
        }
        if (delModal) delModal.style.display = 'none';
        delPendingIdx = null;
      });
    }

    // Tashqariga yoki ESC bosilganda menyuni yopish
    document.addEventListener('click', function(ev) {
      if (ctxMenu && ctxMenu.classList.contains('open')) {
        if (!ev.target.closest('#chatMsgContextMenu')) {
          closeContextMenu();
        }
      }
    });

    document.addEventListener('keydown', function(ev) {
      if (ev.key === 'Escape') {
        closeContextMenu();
        if (pinModal) pinModal.style.display = 'none';
        if (delModal) delModal.style.display = 'none';
      }
    });

    
    // ============================================================
    // BULLETPROOF PIN & UNPIN LOGIC VIA EVENT DELEGATION
    // ============================================================

    // 1. UNPIN TUGMASI (✕) BOSILGANDA
    document.addEventListener('click', function(ev) {
      var unpin = ev.target.closest('#btnUnpinBannerMsg');
      if (unpin) {
        ev.stopPropagation();
        ev.preventDefault();
        var banner = document.getElementById('chatPinnedMessageBanner');
        if (banner) {
          banner.classList.add('hidden');
          banner.classList.remove('active'); banner.style.setProperty('display', 'none', 'important');
        }
        showToast("Xabar qadashdan olib tashlandi");
      }
    }, true);

    // 2. KONTEKST MENYUDAGI "QADASH" (PIN) BOSILGANDA
    document.addEventListener('click', function(ev) {
      var pinBtn = ev.target.closest('#chatMsgContextMenu [data-ctx="pin"]');
      if (pinBtn) {
        ev.stopPropagation();
        ev.preventDefault();
        closeContextMenu();

        // Xabar matnini aniqlash (getContextMsg orqali to'g'ridan-to'g'ri o'qish)
        var ctx = getContextMsg();
        var msgText = (ctx && ctx.msg && ctx.msg.text) ? ctx.msg.text : "";
        if (!msgText) {
          var highlighted = document.querySelector('.chat-msg-row.ctx-highlighted');
          if (highlighted) {
            var bubble = highlighted.querySelector('.chat-bubble-card');
            if (bubble) {
              var clone = bubble.cloneNode(true);
              var meta = clone.querySelector('.bubble-meta-float');
              if (meta) meta.remove();
              var sname = clone.querySelector('.bubble-sender-name');
              if (sname) sname.remove();
              var rq = clone.querySelector('.chat-bubble-reply-quote');
              if (rq) rq.remove();
              var reactions = clone.querySelector('.chat-msg-reactions-wrap');
              if (reactions) reactions.remove();
              msgText = clone.textContent.trim();
            }
          }
        }
        window._bissPendingPinText = msgText || "Muhim xabar";

        // 5-rasmdagi modalni ochish
        var pinModal = document.getElementById('tgPinDialogBackdrop');
        if (pinModal) {
          var titleEl = document.getElementById('activeChatTitle');
          var chatName = titleEl ? titleEl.textContent.trim() : 'suhbatdosh';
          var label = document.getElementById('tgPinCheckLabel');
          if (label) {
            label.textContent = "Ushbu xabar " + chatName + " uchun ham ko'rinsinmi?";
          }
          pinModal.style.setProperty('display', 'flex', 'important');
        }
      }
    }, true);

    // 3. PIN MODALDA "QADASH" TUGMASI BOSILGANDA
    document.addEventListener('click', function(ev) {
      var submitBtn = ev.target.closest('#btnTgPinSubmit');
      if (submitBtn) {
        ev.stopPropagation();
        ev.preventDefault();

        var pinModal = document.getElementById('tgPinDialogBackdrop');
        if (pinModal) {
          pinModal.style.setProperty('display', 'none', 'important');
        }

        var bt = document.getElementById('chatPinnedBannerText');
        if (bt) {
          bt.textContent = window._bissPendingPinText || "Qadalgan xabar";
        }

        var banner = document.getElementById('chatPinnedMessageBanner');
        if (banner) {
          banner.classList.remove('hidden');
          banner.style.removeProperty('display');
          banner.classList.add('active'); banner.style.setProperty('display', 'flex', 'important');
        }

        showToast("Xabar muvaffaqiyatli qadandi!");
      }

      var cancelBtn = ev.target.closest('#btnTgPinCancel');
      if (cancelBtn) {
        ev.stopPropagation();
        ev.preventDefault();
        var pinModal = document.getElementById('tgPinDialogBackdrop');
        if (pinModal) {
          pinModal.style.setProperty('display', 'none', 'important');
        }
      }
    }, true);

    
    // ============================================================
    // TELEGRAM NAVIGATION: SCROLL TO PINNED, SCROLL TO REPLY, ↓ BTN
    // ============================================================

    // 1. PINNED BANNERGA BOSILGANDA O'SHA XABARGA SILLIQ BORISH VA HIGHLIGHT
    document.addEventListener('click', function(ev) {
      var banner = ev.target.closest('#chatPinnedMessageBanner');
      if (!banner) return;
      if (ev.target.closest('#btnUnpinBannerMsg')) return; // ✕ bosilsa sakramaydi

      var pinnedText = document.getElementById('chatPinnedBannerText');
      var rawTxt = pinnedText ? pinnedText.textContent.trim() : '';
      if (!rawTxt) return;

      var searchKey = rawTxt.slice(0, 25);
      var targetRow = null;

      // Xabarlar oqimidan qidiramiz
      document.querySelectorAll('.chat-msg-row').forEach(function(row) {
        if (!targetRow && row.textContent.indexOf(searchKey) !== -1) {
          targetRow = row;
        }
      });

      if (targetRow) {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetRow.classList.add('msg-target-highlight');
        setTimeout(function() {
          targetRow.classList.remove('msg-target-highlight');
        }, 1600);
      }
    });

    // 2. JAVOB (REPLY QUOTE) BOSILGANDA ASL XABARGA BORISH VA HIGHLIGHT
    document.addEventListener('click', function(ev) {
      var quote = ev.target.closest('.js-reply-quote-click');
      if (!quote) return;

      var currentMsgRow = quote.closest('.chat-msg-row');
      var rSender = quote.dataset.replySender || '';
      var rText = (quote.dataset.replyText || '').trim().slice(0, 30);
      var targetRow = null;

      document.querySelectorAll('.chat-msg-row').forEach(function(row) {
        if (row === currentMsgRow) return; // O'zini o'zi nishonga olmaslik
        if (!targetRow && rText) {
          var card = row.querySelector('.chat-bubble-card');
          if (card) {
            var clone = card.cloneNode(true);
            var innerQuote = clone.querySelector('.chat-bubble-reply-quote');
            if (innerQuote) innerQuote.remove();
            if (clone.textContent.indexOf(rText) !== -1) {
              targetRow = row;
            }
          }
        }
      });

      if (!targetRow && rText) {
        // Fallback qidiruv
        document.querySelectorAll('.chat-msg-row').forEach(function(row) {
          if (row !== currentMsgRow && !targetRow && row.textContent.indexOf(rText) !== -1) {
            targetRow = row;
          }
        });
      }

      if (targetRow) {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetRow.classList.add('msg-target-highlight');
        setTimeout(function() {
          targetRow.classList.remove('msg-target-highlight');
        }, 1800);
      }
    });

    // 3. JAVOB BERISH BOSILGANDA ANIQ MATN BILAN BANNER OCHISH VA SAQLASH
    document.addEventListener('click', function(ev) {
      var replyBtn = ev.target.closest('#chatMsgContextMenu [data-ctx="reply"]');
      if (!replyBtn) return;
      ev.stopPropagation();
      ev.preventDefault();
      closeContextMenu();

      var ctx = getContextMsg();
      var senderName = "Suhbatdosh";
      var msgText = "";
      var targetMidx = (ctx && ctx.idx !== undefined) ? ctx.idx : null;

      if (ctx && ctx.msg) {
        senderName = ctx.msg.mine ? "Siz" : (ctx.msg.sender || "Suhbatdosh");
        msgText = ctx.msg.text || (ctx.msg.isVoice ? "Ovozli xabar" : (ctx.msg.isPhoto ? "Foto" : (ctx.msg.docName || "Hujjat")));
      } else {
        var highlighted = document.querySelector('.chat-msg-row.ctx-highlighted');
        if (highlighted) {
          if (highlighted.dataset.midx !== undefined) {
            targetMidx = Number(highlighted.dataset.midx);
          }
          var snameEl = highlighted.querySelector('.bubble-sender-name');
          if (snameEl) senderName = snameEl.textContent.trim();
          else if (highlighted.classList.contains('mine')) senderName = "Siz";
          else {
            var titleEl = document.getElementById('activeChatTitle');
            if (titleEl) senderName = titleEl.textContent.trim();
          }

          var bubble = highlighted.querySelector('.chat-bubble-card');
          if (bubble) {
            var clone = bubble.cloneNode(true);
            var meta = clone.querySelector('.bubble-meta-float');
            if (meta) meta.remove();
            var sn = clone.querySelector('.bubble-sender-name');
            if (sn) sn.remove();
            var rq = clone.querySelector('.chat-bubble-reply-quote');
            if (rq) rq.remove();
            var rw = clone.querySelector('.chat-msg-reactions-wrap');
            if (rw) rw.remove();
            msgText = clone.textContent.trim();
          }
        }
      }

      if (!msgText) msgText = "Xabar";

      window._bissReplyTarget = {
        sender: senderName,
        text: msgText,
        midx: targetMidx
      };

      var banner = document.getElementById('chatComposeStateBanner');
      var bTitle = document.getElementById('composeStateTitle');
      var bPrev = document.getElementById('composeStatePreview');
      if (banner && bTitle && bPrev) {
        bTitle.textContent = senderName;
        bPrev.textContent = msgText;
        banner.dataset.targetMidx = targetMidx !== null ? targetMidx : '';
        banner.dataset.targetText = msgText;
        banner.classList.add('active');
        banner.style.setProperty('display', 'flex', 'important');
      }

      var input = document.getElementById('chatMessageInput');
      if (input) input.focus();
    }, true);

    // REPLY PREVIEW BANNER BOSILGANDA ASL XABARGA SILLIQ BORISH VA HIGHLIGHT
    document.addEventListener('click', function(ev) {
      var bannerBox = ev.target.closest('#chatComposeStateBanner .tg-reply-content-box') || ev.target.closest('#chatComposeStateBanner');
      if (!bannerBox || ev.target.closest('#btnCancelComposeState')) return;

      var banner = document.getElementById('chatComposeStateBanner');
      var targetMidx = banner ? banner.dataset.targetMidx : null;
      var targetText = (window._bissReplyTarget && window._bissReplyTarget.text) || (document.getElementById('composeStatePreview')?.textContent || '').trim();

      var targetRow = null;
      if (targetMidx !== null && targetMidx !== undefined && targetMidx !== '') {
        targetRow = document.querySelector('.chat-msg-row[data-midx="' + targetMidx + '"]');
      }
      if (!targetRow && targetText) {
        var searchKey = targetText.slice(0, 25);
        document.querySelectorAll('.chat-msg-row').forEach(function(row) {
          if (!targetRow && row.textContent.indexOf(searchKey) !== -1) {
            targetRow = row;
          }
        });
      }

      if (targetRow) {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetRow.classList.add('msg-target-highlight');
        setTimeout(function() {
          targetRow.classList.remove('msg-target-highlight');
        }, 1800);
      }
    });

    // Javob berishni bekor qilish (✕)
    document.addEventListener('click', function(ev) {
      var cancelBtn = ev.target.closest('#btnCancelComposeState');
      if (cancelBtn) {
        ev.stopPropagation();
        window._bissReplyTarget = null;
        var banner = document.getElementById('chatComposeStateBanner');
        if (banner) {
          banner.classList.remove('active');
          banner.style.setProperty('display', 'none', 'important');
        }
      }
    });

    // 4. PASTGA TUSHISH TUGMASI (↓)
    var streamEl = document.getElementById('chatMessagesStream');
    var scrollBtn = document.getElementById('chatScrollToBottomBtn');

    if (streamEl && scrollBtn) {
      streamEl.addEventListener('scroll', function() {
        var distFromBottom = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight;
        if (distFromBottom > 120) {
          scrollBtn.classList.add('visible');
        } else {
          scrollBtn.classList.remove('visible');
        }
      });

      scrollBtn.addEventListener('click', function() {
        streamEl.scrollTo({ top: streamEl.scrollHeight, behavior: 'smooth' });
      });
    }

    
    // ============================================================
    // DUMALOQ TUGMA: MATN BO'LSA SAMOLYOT, BO'SH BO'LSA MIKROFON
    // ============================================================
    window._bissSyncSendOrMicIcon = function() {
      var inp = document.getElementById('chatMessageInput');
      var btn = document.getElementById('btnMainSendOrMic');
      var mic = document.getElementById('iconMicSvg');
      var plane = document.getElementById('iconSendPlaneSvg');
      if (!btn || !mic || !plane) return;

      var hasVal = inp && inp.value.trim().length > 0;
      if (hasVal) {
        mic.style.setProperty('display', 'none', 'important');
        plane.style.setProperty('display', 'block', 'important');
        btn.title = "Yuborish";
        btn.classList.add('mode-send');
        btn.classList.remove('mode-mic');
      } else {
        mic.style.setProperty('display', 'block', 'important');
        plane.style.setProperty('display', 'none', 'important');
        btn.title = "Ovozli xabar yozish";
        btn.classList.add('mode-mic');
        btn.classList.remove('mode-send');
      }
    };

    document.addEventListener('input', function(ev) {
      if (ev.target && ev.target.id === 'chatMessageInput') {
        window._bissSyncSendOrMicIcon();
      }
    });
    document.addEventListener('keyup', function(ev) {
      if (ev.target && ev.target.id === 'chatMessageInput') {
        window._bissSyncSendOrMicIcon();
      }
    });
    document.addEventListener('change', function(ev) {
      if (ev.target && ev.target.id === 'chatMessageInput') {
        window._bissSyncSendOrMicIcon();
      }
    });

    document.addEventListener('click', function(ev) {
      var mainBtn = ev.target.closest('#btnMainSendOrMic');
      if (mainBtn) {
        var inp = document.getElementById('chatMessageInput');
        if (inp && inp.value.trim().length > 0) {
          ev.preventDefault();
          var form = document.getElementById('chatSendForm');
          if (form) form.requestSubmit();
        }
      }
    });

    window._bissSyncSendOrMicIcon();

    console.log('[BIS Staff] Extra features loaded & all 6 context actions ready!');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(initExtraFeatures, 100); });
  } else {
    setTimeout(initExtraFeatures, 100);
  }
})();
