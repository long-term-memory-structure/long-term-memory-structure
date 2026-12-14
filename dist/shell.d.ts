/** A word of a printed command, quoted.
 *
 *  Linux and macOS: between single quotes, with every ' and every backslash written outside them, as backslash-quote and
 *  backslash-backslash. (0.1.2 left a backslash inside the quotes, where fish reads backslash-backslash and
 *  backslash-quote as escapes.)
 *
 *  Windows: the whole word between single quotes, its backslashes as they are ('C:\Users\me'): Git Bash and PowerShell
 *  read it alike. It is one quoted word, never a quoted part and a bare one beside it, which PowerShell reads as two. A
 *  word that holds a single quote stands between double quotes ("C:\Users\O'Brien"), unless it also holds what one of the
 *  two does not read as itself there: no form is then read alike by both, and it is written as bash reads it. */
export declare function quoted(s: string, platform?: string): string;
/** Whether both shells of Windows read what quoted writes there of a word: when not, its form is Git Bash's alone. */
export declare const readAlike: (s: string) => boolean;
/** A word the shell reads as itself, else the word quoted. It never starts with '-' (an option), '=' (zsh looks the rest
 *  up as a command) or '%' (fish reads %self as its process id). On Windows it starts with a letter, _ or a path's /, ./
 *  or ../ (PowerShell hands a script 7 for 007, and nothing for @me), and holds no ',' (which makes a list there). */
export declare function shellWord(s: string, platform?: string): string;
/** ' --' when one of the words an ltms command ends with (the query, the paths) starts with '-': after --, it is not
 *  read as an option. On Windows it is quoted: PowerShell keeps a bare -- for itself when the command is a script, as
 *  the ltms.ps1 that npm makes is. */
export declare const dashFor: (words: readonly string[], platform?: string) => string;
/** A word of a command for PowerShell alone: between single quotes, every one in it written twice (and so the four
 *  typographic ones, each of which it reads as one): no other character means anything there. */
export declare const forPowerShell: (s: string) => string;
export declare const windowsPath: (p: string) => string;
export declare const literalPath: (p: string) => string;
/** A path as it was meant, where the shell left a part of it to the program. On Windows, a ~ that starts it is the home
 *  directory: Git Bash writes that itself, but cmd.exe, Windows PowerShell, and PowerShell before 7.5 hand the ~ on, and a
 *  pin --to ~/claude-pins would go into a new directory named ~. And a drive given alone (C:), its current directory there,
 *  is written C:., since a name joined to C: is one in the drive's root. */
export declare function givenPath(p: string, platform?: string): string;
/** A path that ltms has joined itself, to be printed or given in a command. join takes off a ./ that starts a path: on
 *  Windows a ~ that starts it then, a directory's own name, gets its ./ again, without which givenPath would read it back as
 *  the home directory. */
export declare const literalTilde: (p: string, platform?: string) => string;
/** The path of a name in a directory, so written. */
export declare const pathIn: (dir: string, name: string, platform?: string) => string;
/** The paths given, each by givenPath. On Windows, where only Git Bash does so itself, a path whose last part holds * or
 *  ? (no name there can) stands for the names in its directory which that part matches, sorted: * is any characters, ?
 *  one, case does not count, and a name that starts with '.' is matched only by a part that does. A path that matches no
 *  name stays as it was given, as sh leaves it, and is then reported as missing. */
export declare function givenPaths(paths: readonly string[], platform?: string): string[];
