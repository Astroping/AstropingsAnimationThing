# Community projects

The project gallery on the website is read-only. To share an animation, submit it to this repository through a GitHub pull request; visitors cannot publish from the website.

1. In the animation editor, choose **Export Project** to create an `.astroproj` file.
2. Add that file to this folder.
3. Add an entry to `index.json` with the file name, title, author name, and an optional short description:

   ```json
   [
     {
       "file": "my-animation.astroproj",
       "title": "My animation",
       "author": "Your name",
       "description": "A short description"
     }
   ]
   ```

4. Open a pull request. After it is merged, the project will appear in the community gallery.

Projects in this folder are public. Do not include personal or sensitive information in a project or its audio.
