// ==UserScript==
// @name         DailyDictation Note 快捷键与自动聚焦
// @namespace    http://tampermonkey.net/
// @version      1.6
// @description  为 DailyDictation 添加打开 Note 的快捷键 (F2)，并在弹窗打开后自动聚焦到输入框
// @author       You
// @match        https://dailydictation.com/*
// @match        https://www.dailydictation.com/*
// @run-at       document-end
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const SHORTCUT = {
        altKey: false,
        ctrlKey: false,
        shiftKey: false,
        metaKey: false,
        code: 'F2'
    };

    let wasNoteModalOpen = false;
    let focusInterval = null;
    let lockedDictationInput = null;

    function isMatchShortcut(e) {
        return (
            e.altKey === SHORTCUT.altKey &&
            e.ctrlKey === SHORTCUT.ctrlKey &&
            e.shiftKey === SHORTCUT.shiftKey &&
            e.metaKey === SHORTCUT.metaKey &&
            e.code === SHORTCUT.code
        );
    }

    function isVisible(el) {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function findNoteButton() {
        const candidates = document.querySelectorAll('button, a, [role="button"]');
        for (const el of candidates) {
            if (!isVisible(el)) continue;
            const text = el.textContent.replace(/\s+/g, ' ').trim();
            if (text.length < 30 && /(\+\s*note|edit\s*note)/i.test(text)) {
                return el;
            }
        }
        return null;
    }

    function findNoteTextarea() {
        const textareas = Array.from(document.querySelectorAll('textarea')).filter(isVisible);

        for (const ta of textareas) {
            if (/enter your note|note/i.test(ta.placeholder || '')) {
                return ta;
            }
        }

        for (const ta of textareas) {
            if (ta.id === 'dictationInput') continue;
            const modal = ta.closest('.modal-dialog, .modal, [role="dialog"]');
            if (modal && isVisible(modal)) {
                return ta;
            }
        }

        return null;
    }

    // 弹窗打开期间，临时禁止 #dictationInput 抢回焦点
    function lockDictationFocus() {
        const input = document.getElementById('dictationInput');
        if (input && lockedDictationInput !== input) {
            unlockDictationFocus();
            lockedDictationInput = input;
            input.focus = function () {};
        }
    }

    function unlockDictationFocus() {
        if (lockedDictationInput) {
            delete lockedDictationInput.focus;
            lockedDictationInput = null;
        }
    }

    // 在捕获阶段拦截 #dictationInput 的 blur/focusout，防止其触发网站的自动回焦
    ['blur', 'focusout'].forEach(evtName => {
        document.addEventListener(evtName, (e) => {
            if (e.target && e.target.id === 'dictationInput' && findNoteTextarea()) {
                e.stopImmediatePropagation();
            }
        }, true);
    });

    function stopFocusLoop() {
        if (focusInterval) {
            clearInterval(focusInterval);
            focusInterval = null;
        }
    }

    function focusNoteTextarea() {
        stopFocusLoop();
        lockDictationFocus();
        const startTime = Date.now();
        let loggedSuccess = false;

        const tryFocus = () => {
            const ta = findNoteTextarea();
            if (!ta || ta.disabled || ta.readOnly) return false;

            lockDictationFocus();

            if (document.activeElement !== ta) {
                loggedSuccess = false;
                if (document.activeElement && document.activeElement !== ta && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }
                ta.focus();
                const len = ta.value.length;
                try {
                    ta.setSelectionRange(len, len);
                } catch (_) {}
                console.log('[DD-Note] tryFocus -> activeElement:', document.activeElement);
            } else if (!loggedSuccess) {
                loggedSuccess = true;
                console.log('[DD-Note] SUCCESS! Focused on note textarea:', ta);
            }
            return document.activeElement === ta;
        };

        tryFocus();

        focusInterval = setInterval(() => {
            tryFocus();
            if (Date.now() - startTime > 1500) {
                stopFocusLoop();
            }
        }, 50);
    }

    const observer = new MutationObserver(() => {
        const ta = findNoteTextarea();
        const isOpen = Boolean(ta);
        if (isOpen && !wasNoteModalOpen) {
            wasNoteModalOpen = true;
            focusNoteTextarea();
        } else if (!isOpen && wasNoteModalOpen) {
            wasNoteModalOpen = false;
            stopFocusLoop();
            unlockDictationFocus();
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open']
    });

    document.addEventListener('shown.bs.modal', () => {
        if (findNoteTextarea()) {
            focusNoteTextarea();
        }
    }, true);

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('button, a, [role="button"]');
        if (btn && /(\+\s*note|edit\s*note)/i.test(btn.textContent.trim())) {
            focusNoteTextarea();
        }
    }, true);

    window.addEventListener('keyup', function (e) {
        if (isMatchShortcut(e)) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
        }
    }, true);

    window.addEventListener('keydown', function (e) {
        if (isMatchShortcut(e)) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            if (findNoteTextarea()) {
                focusNoteTextarea();
                return;
            }

            const noteBtn = findNoteButton();
            if (noteBtn) {
                lockDictationFocus();
                setTimeout(() => {
                    noteBtn.click();
                    focusNoteTextarea();
                }, 10);
            }
            return;
        }

        // 在 Note 输入框内按 Ctrl+Enter / Cmd+Enter 直接保存
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            const noteTa = findNoteTextarea();
            if (noteTa && document.activeElement === noteTa) {
                const container = noteTa.closest('.modal-content, .modal-dialog, .modal, [role="dialog"]') || noteTa.parentElement?.parentElement;
                if (container) {
                    const saveBtn = Array.from(container.querySelectorAll('button')).find(
                        btn => isVisible(btn) && /^save$/i.test(btn.textContent.trim())
                    );
                    if (saveBtn) {
                        e.preventDefault();
                        e.stopPropagation();
                        saveBtn.click();
                    }
                }
            }
        }
    }, true);
})();