# About Face 4: The Essentials of Interaction Design — Design Principles Checklist

Use this *About Face 4* checklist from assets/principles/ui-aboutface.md to review prototype interactions consistently. The examples illustrate the principles without defining the project's business scope.

## Chapter 1 — The Digital Product Design Process
1. **Design the interface around the user's mental model. Keep implementation details out of the way.**
   - **Good** A volume slider matches the way people think about turning sound up or down.
   - **Poor** The volume control requires a number from 0 to 255 because that is how the system represents volume internally.
2. **Goal-directed interactions reflect the user's mental model.**
   - **Good** Group features by activity, such as “Edit photos” and “Organize.”
   - **Poor** Group features by code module, such as “DLL calls” and “Database writes.”
3. **Interaction design goes beyond guesswork.**
   - **Good** Use interviews and observations to prioritize features.
   - **Poor** A team in a meeting picks features on a hunch. “I think users will like this.”

## Chapter 3 — Modeling Users Through Personas and Goals
4. **Never make users feel stupid.**
   - **Good** Correct formatting mistakes automatically or offer relevant suggestions.
   - **Poor** An error dialog blames the user with “Invalid input” and offers no explanation.
5. **Design each interface around one primary persona.**
   - **Good** A medical app prioritizes the needs of nurses, its primary users, over those of hospital administrators.
   - **Poor** One interface tries to meet every need of experts, novices, and administrators equally well.

## Chapter 4 — Setting the Vision Through Scenarios and Design Requirements
6. **Define what the product does before designing how it works.**
   - **Good** Identify the need to find contacts quickly before sketching a search box.
   - **Poor** Write the search algorithm first, then look for somewhere to squeeze in a search box.
7. **In the early stages of design, imagine that the interface can work magic.**
   - **Good** Imagine a song playing as soon as someone thinks of it. Use that idea to design smart recommendations.
   - **Poor** Rule out ideas immediately on technical grounds. “Database queries are too slow for real-time search.”

## Chapter 5 — Designing the Product Framework and Refining the Design
8. **Never present a design you dislike. A stakeholder might choose it.**
   - **Good** Present only the three best designs you consider viable.
   - **Poor** Add a weak design to round out the set, only to have the boss pick it.
9. **People experience the product as a whole. Design form and behavior together.**
   - **Good** The placement of physical buttons works well with the layout of the on-screen controls.
   - **Poor** A beautifully designed case gets in the way of the app's most common edge gesture.

## Chapter 8 — Digital Etiquette
10. **Let computers do the tedious work and people do the thinking.**
    - **Good** The software extracts the date of birth from a national ID number and fills it in automatically.
    - **Poor** The software asks for the ID number and date of birth separately.
11. **Software should behave like a considerate person.**
    - **Good** The app reopens where the reader left off.
    - **Poor** The app always opens on the home screen, forgetting everything the user did last time.
12. **If something is worth doing, it's worth having the app remember it.**
    - **Good** Remember the window size and position the user chose.
    - **Poor** The app opens in a small default window every time, forcing the user to resize it.

## Chapter 9 — Platforms and Postures
13. **Choose the technology platform in tandem with interaction design.**
    - **Good** Choose a tablet because the design relies on multitouch gestures.
    - **Poor** Choose a cheap device without a touchscreen, then try to force touch interactions onto it.
14. **Optimize sovereign applications for full-screen use.**
    - **Good** A video editor uses the entire screen for the timeline, preview, and tools.
    - **Poor** A complex customer relationship management system runs in a small window and constantly opens additional windows.
15. **Use a restrained visual style for sovereign interfaces.**
    - **Good** Excel uses neutral colors to reduce eye strain during long sessions.
    - **Poor** An office app distracts users with brightly saturated background textures or animations.
16. **Support a rich set of input methods in sovereign applications.**
    - **Good** Offer keyboard shortcuts, context menus, and drag and drop.
    - **Poor** Every action requires clicking through the menu bar.
17. **Maximize the document view in sovereign applications.**
    - **Good** The canvas takes up most of the screen in a drawing app.
    - **Poor** Toolbars and sidebars take up half the screen, leaving little room for the document.
18. **Keep transient applications simple, clear, and focused.**
    - **Good** A calculator widget does one job and has large, legible keys.
    - **Poor** A simple volume control has nested menus and complex settings.
19. **Keep transient applications to a single window and view.**
    - **Good** A sticky notes app lets people write and read a note in one small window.
    - **Poor** A simple file extraction utility opens three separate dialogs to ask about options.
20. **Reopen transient applications in their previous position and configuration.**
    - **Good** A mixer plug-in reopens in the bottom-right corner where the user left it.
    - **Poor** A sticky note always opens in the middle of the screen, obscuring the user's work.
21. **Optimize self-service kiosks for first-time use.**
    - **Good** A museum guide screen offers a single large “Start” button and requires no sign-in.
    - **Poor** An airport check-in kiosk is so complex that travelers must learn the interface before they can follow the steps.

## Chapter 10 — Optimizing for Intermediate Users
22. **Don't weld the training wheels on.**
    - **Good** Let people turn off onboarding or the tip of the day.
    - **Poor** Every action launches a confirmation wizard that users cannot skip.
23. **Nobody wants to stay a beginner.**
    - **Good** Show shortcuts alongside menu commands to help people become more proficient.
    - **Poor** The interface offers only a step-by-step wizard, with no faster way to work.
24. **Optimize for intermediate users.**
    - **Good** Put common tools on the toolbar for easy access and keep advanced commands in menus.
    - **Poor** Two buttons cater only to beginners, or a dense array of parameters caters only to experts.
25. **Inflect the interface to suit typical navigation patterns.**
    - **Good** Keep “Reply” and “Delete” within easy reach in a mail app.
    - **Poor** Bury a frequently used command like “Save” three levels deep in a menu.
26. **People will put in the effort when the reward is worthwhile.**
    - **Good** People spend time learning complex 3D modeling software because it lets them create stunning work.
    - **Poor** Checking a simple weather forecast requires filling out a detailed personal profile.
27. **Assume your users are intelligent and very busy.**
    - **Good** Keep prompts short and direct.
    - **Poor** Long greetings and obvious instructions take up space. “Click this button to continue…”

## Chapter 11 — Orchestration and Flow
28. **However impressive the interface, less is better.**
    - **Good** The Google home page offers a single search box.
    - **Poor** An internal administration system is full of decorative borders, 3D buttons, and irrelevant animations.
29. **Avoid dialogs for routine status updates.**
    - **Good** When printing finishes, show a subtle status bar message or flash the system tray icon.
    - **Poor** A modal dialog says “Printing completed successfully. Click OK.”
30. **Let users undo routine actions without asking for confirmation every time.**
    - **Good** Let users drag a file to the trash and offer an “Undo” button.
    - **Poor** Every deletion opens a dialog asking “Are you sure you want to delete this?”

## Chapter 12 — Reducing Work and Eliminating Excise
31. **Eliminate as much overhead (excise) as possible.**
    - **Good** The software detects and configures printers automatically.
    - **Poor** Users must choose a port and driver manually every time they print.
32. **Keep unnecessary questions from bringing work to a halt.**
    - **Good** Retry a failed download automatically.
    - **Poor** An “Error 404” dialog waits for the user to click “OK” to continue, even though the download has already stopped.
33. **Let users act without asking permission.**
    - **Good** Clicking text lets the user edit it directly.
    - **Poor** Users must click “Edit mode” before they can change the content.
34. **Allow input wherever you display output.**
    - **Good** Clicking a displayed number lets the user change it.
    - **Poor** The filename appears in one place, but renaming it requires digging through the properties menu.
35. **Major changes must bring clear improvements.**
    - **Good** The flat design of iOS 7 overhauled the visual language and introduced new interaction conventions.
    - **Poor** Move the “OK” button from right to left just to be different.

## Chapter 13 — Metaphors, Idioms, and Affordances
36. **Most people would rather succeed than become experts.**
    - **Good** One click on “Remove red-eye” fixes the photo.
    - **Poor** The app explains the optics in detail and leaves users to adjust the color channels manually.
37. **Never distort an interface to fit a metaphor.**
    - **Good** A digital calendar offers a continuously scrolling list.
    - **Poor** A digital address book mimics a paper book with page-turn animations that slow down searches.
38. **Every idiom takes learning. A good one takes learning only once.**
    - **Good** Once people learn that the “X” in the top-right corner closes a window, they can use it everywhere.
    - **Poor** Swiping left deletes an item in one app and archives it in another.
39. **Rich visual feedback is essential to successful direct manipulation.**
    - **Good** A translucent file icon follows the pointer during a drag, and the destination folder lights up.
    - **Poor** Nothing changes visually during a drag. Users learn whether it worked only when they release the mouse button.
40. **Use visual cues to show how elements respond to interaction (pliancy) wherever possible.**
    - **Good** A button looks raised or changes color on hover to signal that users can click it.
    - **Poor** A button looks like plain text, with no hint that it responds to clicks.

## Chapter 14 — Rethinking Data Entry, Storage, and Retrieval
41. **The application is responsible for resolving errors even when it didn't cause them.**
    - **Good** When the connection drops, the app stores data locally and uploads it automatically when the connection returns.
    - **Poor** The app reports a connection error and discards what the user just typed.
42. **Flag questionable input for review and preserve what the user entered.**
    - **Good** The software accepts an unusual address and flags it for review.
    - **Poor** The software blocks saving until the address exactly matches the database's formatting rules.
43. **Save documents and settings automatically.**
    - **Good** Google Docs saves each change as it happens.
    - **Poor** Closing an unsaved document triggers a “Save changes?” prompt. One accidental click on “No” loses the work.
44. **Put files where users can find them.**
    - **Good** Save to Documents or the Desktop by default.
    - **Poor** Save by default to a system folder buried deep in the application's installation directory.

## Chapter 17 — Integrating Visual Design
45. **Make elements that behave differently look different.**
    - **Good** Links appear in blue with an underline, while ordinary text appears in black.
    - **Poor** Buttons and headings use identical fonts, colors, and backgrounds.
46. **Communicate function and behavior visually.**
    - **Good** A slider has a visible track that suggests dragging.
    - **Poor** A switch looks like a static image.
47. **Remove elements until the design breaks, then put back the last one you removed.**
    - **Good** Remove unnecessary vertical table borders and keep just the horizontal rules to guide the eye.
    - **Poor** Decorative lines and meaningless icons fill every bit of empty space.
48. **Use visuals to show what something is and text to identify which one.**
    - **Good** A printer icon represents printing, and the adjacent text names the printer model.
    - **Poor** Every device has the same generic icon. Users must read the text to tell a printer from a fax machine.
49. **Follow standards unless you have a genuinely better alternative.**
    - **Good** Use Ctrl+C to copy.
    - **Poor** Invent Ctrl+K for copy because K stands for “Kopy.”
50. **Allow flexibility within a consistent design.**
    - **Good** Standard confirmation buttons are blue, while buttons for dangerous actions such as “Delete” are red.
    - **Poor** Making “Delete” blue for consistency leads to accidental clicks.

## Chapter 18 — Designing for the Desktop
51. **The usefulness of any interaction idiom depends on context.**
    - **Good** Use a scrollbar for a long document.
    - **Poor** Use a scrollbar for a choice between “Yes” and “No.”
52. **A dialog is another room. Give users a good reason to go there.**
    - **Good** Clicking “Print” opens a settings dialog for a separate part of the task.
    - **Poor** Clicking “Bold” opens a dialog asking “Are you sure you want to make this bold?”
53. **Offer functions in the window where people use them.**
    - **Good** Place font controls directly above the text editor.
    - **Poor** Users must open “Preferences” from the “Options” menu to find font settings.
54. **Use menus as a teaching tool (a pedagogic vector).**
    - **Good** Show “Ctrl+C” beside “Copy” in the menu to teach the shortcut.
    - **Poor** The command is available only through a keyboard shortcut and appears in no menu.
55. **Disable menu items when they don't apply.**
    - **Good** With no text selected, “Copy” appears gray and is disabled.
    - **Poor** Clicking “Copy” with no text selected triggers a “Nothing selected” error.
56. **Use consistent visual symbols for related commands.**
    - **Good** Use the same print icon on the toolbar and in the menu.
    - **Poor** Use a printer icon on the toolbar and a sheet of paper in the menu.
57. **Give experienced users quick access to frequent commands through toolbars.**
    - **Good** Put common formatting commands such as bold and italic on the toolbar.
    - **Poor** Give “Help” or “About” the most prominent spot on the toolbar.
58. **Provide tooltips for all toolbar controls and icons that act as controls.**
    - **Good** Hovering over the icon reveals “Print (Ctrl+P).”
    - **Poor** Hovering over a row of obscure icons reveals nothing.
59. **Support both mouse and keyboard for navigation and selection.**
    - **Good** Users can select text with the mouse or with Shift and the arrow keys.
    - **Poor** Only the mouse wheel scrolls the list. The up and down arrow keys have no effect.
60. **Use cursor cues to show the effect of modifier keys (metakeys).**
    - **Good** Holding Ctrl while dragging a file adds a “+” beside the pointer to indicate copying.
    - **Poor** The drag cursor looks the same whether or not the user holds Ctrl.
61. **Use a single click to select data or objects or to change a control's state.**
    - **Good** A single click selects an icon.
    - **Poor** In a desktop app outside the browser, a single click on an icon immediately opens the file.
62. **A double-click adds an action to the single-click behavior.**
    - **Good** A double-click selects and opens the item.
    - **Poor** A double-click deletes the item, triggering a dangerous action.
63. **Select an object or data as soon as the user presses the mouse button over it.**
    - **Good** The selection highlights the instant the mouse button goes down.
    - **Poor** Selection waits until the user releases the mouse button, making the interface feel sluggish.
64. **Pressing the mouse button on a control proposes an action. Releasing it commits the action.**
    - **Good** The button appears depressed on mouse-down. Moving away before releasing cancels the action, giving the user a chance to reconsider.
    - **Poor** The action fires as soon as the user presses the mouse button.
65. **Make selection visually obvious and unambiguous.**
    - **Good** A selected file has white text on a dark blue background.
    - **Poor** The selected item's border gets only slightly thicker.
66. **Potential drop targets must show whether they can accept the item.**
    - **Good** A folder highlights as the user drags a file over it.
    - **Poor** The folder gives no indication that it can accept the file being dragged over it.
67. **The drag cursor must visually identify the source object.**
    - **Good** A translucent image of the file follows the pointer during the drag.
    - **Poor** Only a plain arrow pointer appears during the drag.
68. **Every scrollable drop target must support automatic scrolling.**
    - **Good** Dragging an item to the bottom edge of a list scrolls the list down automatically.
    - **Poor** The list stays still at the edge, making it impossible to drag an item beyond the visible area.
69. **Debounce all drag operations.**
    - **Good** Start a drag only after the pointer moves more than 3 pixels with the mouse button down, filtering out small involuntary movements.
    - **Poor** Moving just 1 pixel starts a drag, turning intended clicks into drags.
70. **Any application that requires precise alignment must provide fine adjustment controls (verniers).**
    - **Good** A drawing app offers guides, grid snapping, or numeric coordinate entry.
    - **Poor** Users must align pixels by eye with the mouse alone.

## Chapter 19 — Designing for Mobile and Other Devices
71. **Most mobile apps have a transient posture.**
    - **Good** People check the weather or reply to a message, then leave the app.
    - **Poor** A mobile version of Excel copies the complex desktop interface in an attempt to keep people immersed in long work sessions.
72. **Limit the number and directions of animated screen transitions.**
    - **Good** New pages consistently slide in from the right and exit to the left.
    - **Poor** Some pages fly in from above, others rise from below, and others fade in and out, leaving users disoriented.
73. **Offer guided tours to help first-time users.**
    - **Good** On first launch, introduce the key features in three screens.
    - **Poor** New users land in a complex interface with no guidance.
74. **Use overlays to explain gestures.**
    - **Good** A translucent overlay says “Swipe left to delete.”
    - **Poor** Gesture instructions are buried in a long passage on the “About” page.

## Chapter 20 — Designing for the Web
75. **Preserve context with a persistent header.**
    - **Good** The logo and search box stay at the top as the user scrolls.
    - **Poor** The navigation bar scrolls out of view, leaving users unsure which section they are in.
76. **Breadcrumbs with lateral links speed up navigation.**
    - **Good** In “Home > Electronics > Cameras,” clicking “Electronics” takes the user up one level.
    - **Poor** Only the current page title is visible. Going back requires repeatedly clicking the browser's Back button.
77. **Autocomplete, automatic suggestions, and faceted search help people find things faster.**
    - **Good** Typing “iph” brings up suggestions for “iPhone 13” and “iPhone 14.”
    - **Poor** Users must enter the full name exactly. One typo produces “No results.”
78. **Make scrolling engaging.**
    - **Good** Parallax scrolling or lazy loading makes browsing feel smooth and natural.
    - **Poor** Loading vast amounts of text and images at once makes scrolling stutter and leaves a tiny scrollbar thumb.
79. **Infinite scrolling and site footers are mutually exclusive idioms.**
    - **Good** A feed scrolls indefinitely and keeps important links in the sidebar or hamburger menu.
    - **Poor** “Contact us” sits in the footer below an infinite feed. Users can never scroll far enough to reach it.
80. **If you have only one version of your site, make it responsive.**
    - **Good** The layout adapts to the screen width so people can read the site on phones and computers.
    - **Poor** Phones show a scaled-down desktop page with text too small to read.

## Chapter 21 — Design Details for Controls and Dialogs
81. **Use links for navigation and buttons for actions.**
    - **Good** “Save” is a button and “View privacy policy” is a link.
    - **Poor** A text link submits a form, or a large button takes users to another page.
82. **Use icons to distinguish important text entries in lists.**
    - **Good** An icon beside each filename identifies its type, such as PDF or Word.
    - **Poor** A text-only list makes file types hard to distinguish at a glance.
83. **Avoid horizontal scrolling for text.**
    - **Good** Text wraps automatically.
    - **Poor** A narrow text box forces readers to drag a scrollbar back and forth to read long sentences.
84. **Use bounded controls for bounded input.**
    - **Good** A slider sets the volume from 0 to 100.
    - **Poor** A volume text box lets users type “1000” or “abc.”
85. **Use read-only display controls for output-only text.**
    - **Good** A plain text label shows the status.
    - **Poor** The status appears in a field that looks editable but accepts no changes.
86. **Keep primary interactions in the main window.**
    - **Good** A media player puts play and pause on the main screen.
    - **Poor** Play and pause are buried in the “Controls” menu.
87. **Use dialogs for functions outside the primary interaction flow.**
    - **Good** “Print settings” and “Preferences” open in dialogs.
    - **Poor** Moving to the next page requires a dialog.
88. **Use dialogs to group controls and information about a single domain object or application function.**
    - **Good** An “Image properties” dialog brings together all settings for that image.
    - **Poor** One generic “Settings” dialog mixes settings for unrelated features.
89. **Use verbs in the title bars of function dialogs.**
    - **Good** The title reads “Insert hyperlink.”
    - **Poor** The title reads “Hyperlink” or “Menu.”
90. **Include the object's name in the title bar of a properties dialog.**
    - **Good** The title reads “Properties for ‘Logo.png’.”
    - **Poor** The title says only “Properties.”
91. **Distinguish modeless dialogs from modal dialogs.**
    - **Good** A modeless tools panel looks distinctly different from a modal “Save as” window.
    - **Poor** All secondary windows look alike, so users cannot tell which one requires attention first.
92. **Avoid terminating command buttons in modeless dialogs.**
    - **Good** Changes in a tools panel take effect immediately. The panel has a close button and no “OK” button.
    - **Poor** A modeless search box requires “OK” to start a search. It should search immediately or offer a dedicated “Find” button.
93. **Keep the labels of terminating buttons stable.**
    - **Good** Keep the “Cancel” button available at all times.
    - **Poor** “Cancel” changes to “Close” depending on whether the user has made changes. The button stays in place but changes meaning.
94. **Tell users when the application is unresponsive.**
    - **Good** Show an hourglass, a spinning cursor, or a progress bar.
    - **Poor** The interface freezes without explanation, making users think the computer has crashed.
95. **Never use transient dialogs for errors, warnings, or confirmations.**
    - **Good** A “Connection failed” banner stays at the top until the user dismisses it or the connection returns.
    - **Poor** A “Save failed” toast flashes in the middle of the screen for three seconds and disappears before the user can read it.
96. **Every interaction idiom has practical limits.**
    - **Good** Use a list to display 50 choices.
    - **Poor** Use 50 radio buttons to display 50 choices.
97. **Avoid stacking tabs.**
    - **Good** When tabs become numerous, allow scrolling or offer a drop-down menu.
    - **Poor** Selecting a tab in a back row moves the entire row to the front, causing visual confusion.
98. **Most error dialogs bring work to a needless halt.**
    - **Good** Prevent errors or handle them quietly.
    - **Poor** An “Expected an integer” error dialog interrupts the user's flow.
99. **Make errors impossible.**
    - **Good** Show only a numeric keypad for a numeric postal code.
    - **Poor** Show a full keyboard, then report an error after the user types letters.
100. **People feel humiliated when software tells them they have failed.**
     - **Good** “It looks like the page we're looking for is gone.” The message attributes the problem to the system or circumstances.
     - **Poor** “You entered an invalid URL.” The message blames the user.
101. **Act without asking.**
     - **Good** Save the draft automatically on exit.
     - **Poor** Every exit triggers a dialog asking “Do you want to save?”
102. **Make every action reversible.**
     - **Good** Provide an “Undo” command.
     - **Poor** The only choices are “OK” and “Cancel.” Users must rely on confirmation prompts because they cannot undo a mistake.
103. **Provide modeless feedback to help users avoid errors.**
     - **Good** A password strength meter updates as the user types.
     - **Poor** Only after submission does a dialog warn that the password is too weak.
