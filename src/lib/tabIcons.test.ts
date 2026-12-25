import { describe, expect, it } from 'vitest'
import { File, FileArchive, FileAudio, FileCode, FileImage, FileJson, FileSpreadsheet, FileText, FileVideo } from 'lucide-react'
import { fileIconFor } from './tabIcons'

describe('fileIconFor', () => {
  it('maps common extensions to their type icon', () => {
    expect(fileIconFor('src/app/page.tsx')).toBe(FileCode)
    expect(fileIconFor('assets/qasite/index.html')).toBe(FileCode)
    expect(fileIconFor('assets/qa-diff-strip.txt')).toBe(FileText)
    expect(fileIconFor('README.md')).toBe(FileText)
    expect(fileIconFor('package.json')).toBe(FileJson)
    expect(fileIconFor('data/export.csv')).toBe(FileSpreadsheet)
    expect(fileIconFor('assets/photo.PNG')).toBe(FileImage)
    expect(fileIconFor('assets/diagram.svg')).toBe(FileImage)
    expect(fileIconFor('audio/note.mp3')).toBe(FileAudio)
    expect(fileIconFor('video/demo.mp4')).toBe(FileVideo)
    expect(fileIconFor('build/archive.zip')).toBe(FileArchive)
    expect(fileIconFor('notes/file.unknownext')).toBe(File)
    expect(fileIconFor('Makefile')).toBe(FileCode)
    expect(fileIconFor('.env')).toBe(FileCode)
    expect(fileIconFor('C:\Users\misha\Flowr-Test\assets\qasite\index.html')).toBe(FileCode)
  })
})
